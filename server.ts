import express, { Request, Response, NextFunction } from "express";
import path from "path";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import nodemailer from "nodemailer";
import { RELIABILITY_IQ_SYSTEM_INSTRUCTION } from "./server/knowledgeBase";

// Server-side signing secret for HMAC-SHA256 cookies (env or ephemeral CSPRNG)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

const COOKIE_VISITOR_ID = "riq_sid";
const COOKIE_CONSENT = "riq_consent";
const COOKIE_ADMIN = "riq_admin_session";

// In-memory scrypt hash when ADMIN_PASSCODE env var is not configured
let bootstrappedAdminHash: string | null = null;

interface CookiePreferences {
  necessary: true;
  preferences: boolean;
  analytics: boolean;
}

interface CapturedLeadRecord {
  id: string;
  name: string;
  email: string;
  phone?: string;
  service: string;
  message: string;
  date: string;
  source: "chat" | "form";
  deliveredViaGmail: boolean;
}

// In-memory store for captured leads in the preview environment
const capturedLeads: CapturedLeadRecord[] = [];

// ---------------- Security & Cookie Utilities ----------------

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;

  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function buildSecureCookieHeader(name: string, value: string, maxAgeSeconds: number): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=None",
    "Partitioned",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (maxAgeSeconds <= 0) {
    parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  }
  return parts.join("; ");
}

function appendSetCookie(res: Response, cookieHeader: string) {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", cookieHeader);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieHeader]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookieHeader]);
  }
}

function signCookiePayload(payload: Record<string, unknown>, ttlMs: number): string {
  const enriched = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(enriched), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySignedCookie<T extends Record<string, unknown>>(token?: string): (T & { exp: number }) | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T & { exp?: unknown };
    if (!parsed || typeof parsed.exp !== "number" || Date.now() >= parsed.exp) {
      return null;
    }
    return parsed as T & { exp: number };
  } catch {
    return null;
  }
}

function hashPasscodeScrypt(passcode: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(passcode, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPasscodeScrypt(passcode: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const derivedBuf = crypto.scryptSync(passcode, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(a, "utf8").digest();
  const digestB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function getEnvAdminPasscode(): string | null {
  const raw = process.env.ADMIN_PASSCODE?.trim();
  return raw && raw.length > 0 ? raw : null;
}

function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminPasscode() || bootstrappedAdminHash);
}

function verifyAdminCredential(candidate: string): boolean {
  const envPass = getEnvAdminPasscode();
  if (envPass) {
    return timingSafeCompareStrings(candidate, envPass);
  }
  if (bootstrappedAdminHash) {
    return verifyPasscodeScrypt(candidate, bootstrappedAdminHash);
  }
  return false;
}

function sanitizeHeaderText(value: unknown, maxLen = 120): string {
  return String(value ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function sanitizeBodyText(value: unknown, maxLen = 3000): string {
  return String(value ?? "")
    .replace(/\0/g, "")
    .trim()
    .slice(0, maxLen);
}

function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.socket.remoteAddress || "unknown";
}

function createRateLimiter({
  windowMs,
  maxRequests,
  message,
}: {
  windowMs: number;
  maxRequests: number;
  message: string;
}) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const ip = getClientIp(req);

    if (buckets.size > 2000) {
      for (const [key, times] of buckets.entries()) {
        const fresh = times.filter((t) => now - t < windowMs);
        if (fresh.length === 0) buckets.delete(key);
        else buckets.set(key, fresh);
      }
    }

    const existing = (buckets.get(ip) || []).filter((t) => now - t < windowMs);
    if (existing.length >= maxRequests) {
      const oldest = existing[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      return res.status(429).json({ error: message });
    }

    existing.push(now);
    buckets.set(ip, existing);
    next();
  };
}

function verifySameOriginRequest(req: Request, res: Response, next: NextFunction) {
  const expectedRaw = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase();

  const normalizeHost = (host: string) =>
    host.replace(/^127\.0\.0\.1(:|$)/, "localhost$1");

  const expectedHost = normalizeHost(expectedRaw);

  const originHeader = req.headers.origin;
  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader);
      if (expectedHost && normalizeHost(parsedOrigin.host.toLowerCase()) !== expectedHost) {
        return res.status(403).json({ error: "Cross-origin request rejected" });
      }
    } catch {
      return res.status(403).json({ error: "Invalid Origin header" });
    }
  } else if (req.headers.referer) {
    try {
      const parsedRef = new URL(req.headers.referer);
      if (expectedHost && normalizeHost(parsedRef.host.toLowerCase()) !== expectedHost) {
        return res.status(403).json({ error: "Cross-origin referer rejected" });
      }
    } catch {
      return res.status(403).json({ error: "Invalid Referer header" });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    const hasOrigin = Boolean(originHeader);
    const hasXhr = req.headers["x-requested-with"] === "XMLHttpRequest";
    if (!hasOrigin && !hasXhr) {
      return res.status(403).json({ error: "Missing origin verification header" });
    }
  }

  next();
}

// ---------------- Gemini & Lead Helpers ----------------

const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
};

const isValidEmail = (value?: string) =>
  Boolean(value && value.trim().length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()));

const isValidPhone = (value?: string) => {
  if (!value || value.trim().length > 40) return false;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 18;
};

async function dispatchLeadRecord({
  name,
  email,
  phone,
  service,
  details,
  source,
  clientAuthToken,
}: {
  name?: string;
  email?: string;
  phone?: string;
  service?: string;
  details?: string;
  source: "chat" | "form";
  clientAuthToken?: string;
}) {
  const contactName = sanitizeHeaderText(name, 120) || "Prospective Client";
  const cleanEmail = sanitizeHeaderText(email, 160);
  const cleanPhone = sanitizeHeaderText(phone, 40);
  const contactIdentifier = cleanEmail || (cleanPhone ? `WhatsApp/Phone: ${cleanPhone}` : "not-provided");
  const serviceName = sanitizeHeaderText(service, 120) || "General Advisory";
  const cleanDetails = sanitizeBodyText(details, 3000) || "No specific details provided.";

  const formDetails = [
    cleanDetails,
    cleanPhone && cleanEmail ? `Phone / WhatsApp: ${cleanPhone}` : null,
    `Source: ${source === "chat" ? "ReliabilityIQ AI Conversational Lead Capture" : "Website Consultation Form"}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  // Deduplicate identical recent captures from chat turns
  const duplicate = capturedLeads.find(
    (item) =>
      item.email.toLowerCase() === contactIdentifier.toLowerCase() &&
      item.service === serviceName &&
      Date.now() - new Date(item.date).getTime() < 5 * 60 * 1000
  );
  if (duplicate) {
    return { lead: duplicate, emailSent: duplicate.deliveredViaGmail, deduplicated: true };
  }

  let emailSent = false;
  const safeAuthToken = sanitizeHeaderText(clientAuthToken, 2048);

  // 1. Direct Gmail API dispatch if OAuth token is provided
  if (safeAuthToken) {
    try {
      const safeSubject = sanitizeHeaderText(
        `[${source === "chat" ? "AI Chat Lead" : "Form Submission"}] New Inquiry from ${contactName}`,
        200
      );

      const rawEmail = [
        `To: info@reliabilityiqventures.com`,
        `Subject: ${safeSubject}`,
        `Content-Type: text/plain; charset="UTF-8"`,
        `Content-Transfer-Encoding: 7bit`,
        ``,
        `NEW LEAD CAPTURED VIA ${source === "chat" ? "RELIABILITYIQ AI CHAT" : "WEBSITE FORM"}`,
        `=========================================`,
        `Name: ${contactName}`,
        `Contact: ${contactIdentifier}`,
        ...(cleanPhone ? [`Phone / WhatsApp: ${cleanPhone}`] : []),
        `Service Stream: ${serviceName}`,
        `Submission Date: ${new Date().toLocaleString()}`,
        ``,
        `REQUIREMENTS & BRIEF:`,
        cleanDetails,
        ``,
        `=========================================`,
        `Delivered via ReliabilityIQ Ventures platform.`,
      ].join("\r\n");

      const base64Url = Buffer.from(rawEmail)
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

      const gmailRes = await fetch("https://gmail.googleapis.com/v1/users/me/messages/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${safeAuthToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw: base64Url }),
      });

      if (gmailRes.ok) {
        emailSent = true;
      } else {
        const errJson = await gmailRes.json().catch(() => ({}));
        console.error("Gmail API Error:", errJson);
      }
    } catch (gmailErr) {
      console.error("Failed to proxy Gmail dispatch:", gmailErr);
    }
  }

  // 2. Fallback Nodemailer if SMTP credentials are provided
  if (!emailSent && process.env.COMPANY_EMAIL_USER && process.env.COMPANY_EMAIL_PASS) {
    try {
      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
          user: process.env.COMPANY_EMAIL_USER,
          pass: process.env.COMPANY_EMAIL_PASS,
        },
      });

      await transporter.sendMail({
        from: process.env.COMPANY_EMAIL_USER,
        to: "info@reliabilityiqventures.com",
        subject: sanitizeHeaderText(`[ReliabilityIQ ${source === "chat" ? "AI Lead" : "Inquiry"}] ${contactName}`, 200),
        text: `You have received a new lead (${source})!\n\nName: ${contactName}\nContact: ${contactIdentifier}\nService: ${serviceName}\n\nDetails:\n${formDetails}`,
      });
      emailSent = true;
    } catch (e) {
      console.warn("SMTP email dispatch failed:", e);
    }
  }

  const newLead: CapturedLeadRecord = {
    id: crypto.randomUUID(),
    name: contactName,
    email: contactIdentifier,
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    service: serviceName,
    message: formDetails,
    date: new Date().toISOString(),
    source,
    deliveredViaGmail: emailSent,
  };
  capturedLeads.push(newLead);

  return { lead: newLead, emailSent, deduplicated: false };
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const status = err?.status || err?.code;
      const isTransient = status === 429 || status === 503 || status === 500;
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 450 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

const CHAT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        "Clear, knowledgeable Markdown response grounded in ReliabilityIQ Ventures services, contact details, and consultation workflow.",
    },
    leadCaptured: {
      type: Type.BOOLEAN,
      description:
        "True ONLY when the user has provided valid contact details (email or phone/WhatsApp) AND project intent/inquiry in the conversation (and has not already been logged previously).",
    },
    lead: {
      type: Type.OBJECT,
      description: "Structured lead data extracted from the conversation.",
      properties: {
        name: { type: Type.STRING, description: "Prospect full name or first name if shared." },
        email: { type: Type.STRING, description: "Valid email address shared by the user, else empty string." },
        phone: { type: Type.STRING, description: "Phone or WhatsApp number shared by the user, else empty string." },
        company: { type: Type.STRING, description: "Company or organization name if shared, else empty string." },
        service: { type: Type.STRING, description: "Closest ReliabilityIQ service stream." },
        summary: { type: Type.STRING, description: "Concise summary of user goals, timeline, and requirements." },
        preferredSlot: { type: Type.STRING, description: "Preferred consultation date/time/timezone if mentioned." },
      },
      required: ["name", "email", "phone", "company", "service", "summary", "preferredSlot"],
    },
    leadStage: {
      type: Type.STRING,
      description: "One of: exploring, qualifying, ready_for_contact, captured",
    },
    suggestBookingModal: {
      type: Type.BOOLEAN,
      description:
        "True when the user wants a consultation, quote, or contact follow-up and has not yet shared contact details in chat.",
    },
    followUpSuggestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "2 to 3 concise follow-up suggestion chips (max 5 words each).",
    },
  },
  required: ["reply", "leadCaptured", "lead", "leadStage", "suggestBookingModal", "followUpSuggestions"],
};

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Respect reverse proxy HTTPS headers (AI Studio / Cloud Run)
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  // Hardened HTTP security headers compatible with embedded HTTPS preview iframes & OAuth popups
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    if (req.secure || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  });

  // Strict JSON body size cap
  app.use(express.json({ limit: "64kb" }));

  // Handle oversized or malformed JSON bodies cleanly
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === "entity.too.large") {
      return res.status(413).json({ error: "Request payload too large" });
    }
    if (err instanceof SyntaxError) {
      return res.status(400).json({ error: "Invalid JSON payload" });
    }
    next(err);
  });

  const adminAuthLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    maxRequests: 10,
    message: "Too many authentication attempts. Please wait a few minutes before retrying.",
  });

  const chatLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 25,
    message: "Too many advisor requests. Please wait a moment and try again.",
  });

  const leadLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    maxRequests: 15,
    message: "Too many form submissions. Please wait a few minutes before sending another inquiry.",
  });

  const cookieLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 30,
    message: "Too many preference updates. Please wait a moment.",
  });

  // ---------------- Cookie Consent & Security Session Endpoints ----------------

  app.get("/api/cookies/status", cookieLimiter, (req, res) => {
    const cookies = parseCookies(req);

    // Issue or refresh signed anonymous security session cookie (HttpOnly; Secure; SameSite=None; Partitioned)
    const existingVisitor = verifySignedCookie<{ sid?: string }>(cookies[COOKIE_VISITOR_ID]);
    if (!existingVisitor?.sid) {
      const visitorToken = signCookiePayload(
        { sid: crypto.randomUUID(), iat: Date.now() },
        30 * 24 * 60 * 60 * 1000
      );
      appendSetCookie(
        res,
        buildSecureCookieHeader(COOKIE_VISITOR_ID, visitorToken, 30 * 24 * 60 * 60)
      );
    }

    const consentPayload = verifySignedCookie<{
      preferences?: CookiePreferences;
      updatedAt?: string;
    }>(cookies[COOKIE_CONSENT]);

    if (consentPayload?.preferences) {
      return res.json({
        consented: true,
        preferences: {
          necessary: true,
          preferences: Boolean(consentPayload.preferences.preferences),
          analytics: Boolean(consentPayload.preferences.analytics),
        },
        updatedAt: consentPayload.updatedAt || null,
      });
    }

    return res.json({
      consented: false,
      preferences: {
        necessary: true,
        preferences: false,
        analytics: false,
      },
      updatedAt: null,
    });
  });

  app.post("/api/cookies/preferences", cookieLimiter, verifySameOriginRequest, (req, res) => {
    const body = req.body || {};
    const preferences: CookiePreferences = {
      necessary: true,
      preferences: Boolean(body.preferences),
      analytics: Boolean(body.analytics),
    };
    const updatedAt = new Date().toISOString();

    const cookies = parseCookies(req);
    if (!verifySignedCookie<{ sid?: string }>(cookies[COOKIE_VISITOR_ID])?.sid) {
      const visitorToken = signCookiePayload(
        { sid: crypto.randomUUID(), iat: Date.now() },
        30 * 24 * 60 * 60 * 1000
      );
      appendSetCookie(
        res,
        buildSecureCookieHeader(COOKIE_VISITOR_ID, visitorToken, 30 * 24 * 60 * 60)
      );
    }

    const consentToken = signCookiePayload(
      { preferences, updatedAt },
      180 * 24 * 60 * 60 * 1000
    );
    appendSetCookie(
      res,
      buildSecureCookieHeader(COOKIE_CONSENT, consentToken, 180 * 24 * 60 * 60)
    );

    res.json({
      success: true,
      consented: true,
      preferences,
      updatedAt,
    });
  });

  // ---------------- Admin Authentication & Session Endpoints ----------------

  app.get("/api/admin/status", verifySameOriginRequest, (req, res) => {
    const cookies = parseCookies(req);
    const session = verifySignedCookie<{ role?: string }>(cookies[COOKIE_ADMIN]);
    res.json({
      configured: isAdminConfigured(),
      hasEnvPasscode: Boolean(getEnvAdminPasscode()),
      authenticated: session?.role === "admin",
    });
  });

  app.post("/api/admin/bootstrap", adminAuthLimiter, verifySameOriginRequest, (req, res) => {
    if (isAdminConfigured()) {
      return res.status(409).json({
        error: "An admin passcode is already configured. Please sign in instead.",
      });
    }

    const passcode = typeof req.body?.passcode === "string" ? req.body.passcode.trim() : "";
    if (passcode.length < 8 || passcode.length > 128) {
      return res.status(400).json({
        error: "Passcode must be between 8 and 128 characters.",
      });
    }

    bootstrappedAdminHash = hashPasscodeScrypt(passcode);
    const sessionToken = signCookiePayload(
      { role: "admin", iat: Date.now() },
      2 * 60 * 60 * 1000
    );
    appendSetCookie(res, buildSecureCookieHeader(COOKIE_ADMIN, sessionToken, 2 * 60 * 60));

    return res.json({ success: true, authenticated: true, configured: true });
  });

  app.post("/api/admin/login", adminAuthLimiter, verifySameOriginRequest, (req, res) => {
    if (!isAdminConfigured()) {
      return res.status(400).json({
        error: "Admin passcode has not been set up yet. Please create one first.",
      });
    }

    const passcode = typeof req.body?.passcode === "string" ? req.body.passcode.trim() : "";
    if (!passcode || passcode.length > 128 || !verifyAdminCredential(passcode)) {
      return res.status(401).json({ error: "Invalid admin passcode" });
    }

    const sessionToken = signCookiePayload(
      { role: "admin", iat: Date.now() },
      2 * 60 * 60 * 1000
    );
    appendSetCookie(res, buildSecureCookieHeader(COOKIE_ADMIN, sessionToken, 2 * 60 * 60));

    return res.json({ success: true, authenticated: true });
  });

  app.post("/api/admin/logout", verifySameOriginRequest, (_req, res) => {
    appendSetCookie(res, buildSecureCookieHeader(COOKIE_ADMIN, "", 0));
    return res.json({ success: true, authenticated: false });
  });

  // Internal API route for Admin Panel to fetch leads (verified HttpOnly session cookie)
  app.get("/api/admin/leads", verifySameOriginRequest, (req, res) => {
    const cookies = parseCookies(req);
    const session = verifySignedCookie<{ role?: string }>(cookies[COOKIE_ADMIN]);
    if (session?.role !== "admin") {
      return res.status(401).json({ error: "Unauthorized" });
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ leads: capturedLeads });
  });

  // ---------------- AI Chat & Lead Capture Endpoints ----------------

  app.post("/api/chat", chatLimiter, verifySameOriginRequest, async (req, res) => {
    try {
      const { messages, gmailToken } = req.body || {};
      if (!messages || !Array.isArray(messages) || messages.length === 0 || messages.length > 40) {
        return res.status(400).json({ error: "Invalid messages array" });
      }

      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error:
            "AI Advisor is not configured yet. Please check that GEMINI_API_KEY is set in Settings > Secrets.",
        });
      }

      // Trim to most recent 18 turns & cap message lengths
      const recentMessages = messages.slice(-18).map((msg: any) => ({
        role: msg?.role === "assistant" ? "model" : "user",
        parts: [{ text: sanitizeBodyText(msg?.content, 4000) }],
      }));

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: recentMessages,
          config: {
            systemInstruction: RELIABILITY_IQ_SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
            responseSchema: CHAT_RESPONSE_SCHEMA,
          },
        })
      );

      const rawText = (response.text ?? "").trim();
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return res.json({
          text: rawText || "Thank you for reaching out to ReliabilityIQ Ventures. How can we help with your project?",
          leadCaptured: false,
          leadStage: "exploring",
          suggestBookingModal: false,
          followUpSuggestions: ["Explore Services", "Book Consultation", "WhatsApp Team"],
        });
      }

      const extracted = parsed?.lead || {};
      const hasReachableContact = isValidEmail(extracted.email) || isValidPhone(extracted.phone);
      let savedLeadRecord: CapturedLeadRecord | null = null;
      let emailSent = false;

      if (parsed?.leadCaptured && hasReachableContact) {
        const bearer = req.headers.authorization?.startsWith("Bearer ")
          ? req.headers.authorization.slice(7).trim()
          : "";
        const clientAuthToken = bearer || (typeof gmailToken === "string" ? gmailToken : undefined);
        const summaryParts = [
          extracted.summary,
          extracted.company ? `Company: ${sanitizeHeaderText(extracted.company, 120)}` : null,
          extracted.preferredSlot ? `Preferred Timing: ${sanitizeHeaderText(extracted.preferredSlot, 120)}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        const result = await dispatchLeadRecord({
          name: extracted.name,
          email: extracted.email,
          phone: extracted.phone,
          service: extracted.service,
          details: summaryParts || "Captured directly during ReliabilityIQ AI chat.",
          source: "chat",
          clientAuthToken,
        });

        savedLeadRecord = result.lead;
        emailSent = result.emailSent;
      }

      const suggestions = Array.isArray(parsed?.followUpSuggestions)
        ? parsed.followUpSuggestions.filter((s: unknown) => typeof s === "string" && s.trim()).slice(0, 3)
        : [];

      res.json({
        text:
          parsed?.reply ||
          "Thank you for contacting ReliabilityIQ Ventures. How can I assist with your infrastructure or automation goals?",
        leadCaptured: Boolean(savedLeadRecord),
        emailSent,
        capturedLead: savedLeadRecord
          ? {
              name: savedLeadRecord.name,
              email: isValidEmail(extracted.email) ? sanitizeHeaderText(extracted.email, 160) : undefined,
              phone: isValidPhone(extracted.phone) ? sanitizeHeaderText(extracted.phone, 40) : undefined,
              service: savedLeadRecord.service,
              summary: sanitizeBodyText(extracted.summary || savedLeadRecord.message, 400),
            }
          : null,
        leadStage: parsed?.leadStage || "exploring",
        suggestBookingModal: Boolean(parsed?.suggestBookingModal && !savedLeadRecord),
        followUpSuggestions:
          suggestions.length > 0
            ? suggestions
            : ["99.99% Web Ops", "AI Automations", "Book Consultation"],
      });
    } catch (error: any) {
      console.error("Error in chat endpoint:", error);
      const status = Number(error?.status || error?.code);
      if (status === 400 || status === 403) {
        return res.status(status).json({
          error:
            "Unable to authenticate with the AI service. Please verify the API key in Settings > Secrets.",
        });
      }
      if (status === 429) {
        return res.status(429).json({
          error:
            "AI Advisor is experiencing high demand right now. Please try again in a moment or book a consultation directly.",
        });
      }
      res.status(500).json({
        error: "Unable to reach the AI Advisor right now. Please try again or book a consultation directly.",
      });
    }
  });

  app.post("/api/lead", leadLimiter, verifySameOriginRequest, async (req, res) => {
    try {
      const { name, email, phone, message, details, service, gmailToken, source } = req.body || {};

      const hasValidContact = isValidEmail(email) || isValidPhone(phone);
      const cleanName = sanitizeHeaderText(name, 120);
      if (!cleanName || !hasValidContact) {
        return res.status(400).json({
          error: "Please provide your name and a valid email address or phone number.",
        });
      }

      const bearer = req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.slice(7).trim()
        : "";
      const clientAuthToken = bearer || (typeof gmailToken === "string" ? gmailToken : undefined);

      const result = await dispatchLeadRecord({
        name: cleanName,
        email,
        phone,
        service,
        details: details || message,
        source: source === "chat" ? "chat" : "form",
        clientAuthToken,
      });

      res.json({
        success: true,
        emailSent: result.emailSent,
        deliveredViaGmail: result.emailSent,
        message: result.emailSent
          ? "Form submission delivered directly to info@reliabilityiqventures.com!"
          : "Lead captured successfully in platform database.",
      });
    } catch (error) {
      console.error("Error capturing lead:", error);
      res.status(500).json({ error: "Failed to capture lead" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".mp4")) {
            res.setHeader("Content-Type", "video/mp4");
            res.setHeader("Accept-Ranges", "bytes");
          } else if (filePath.endsWith(".mp3")) {
            res.setHeader("Content-Type", "audio/mpeg");
            res.setHeader("Accept-Ranges", "bytes");
          }
        },
      })
    );
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
