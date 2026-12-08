import express, { Request, Response, NextFunction } from "express";
import path from "path";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import nodemailer from "nodemailer";
import { RELIABILITY_IQ_SYSTEM_INSTRUCTION } from "./server/knowledgeBase";
import { buildAcknowledgmentLetter, AcknowledgmentLetterContent } from "./src/lib/acknowledgmentLetter";

// Server-side signing secret for HMAC-SHA256 cookies (env or ephemeral CSPRNG)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

const COOKIE_VISITOR_ID = "riq_sid";
const COOKIE_CONSENT = "riq_consent";
const COOKIE_ADMIN = "riq_admin_session";

// In-memory scrypt hash when ADMIN_PASSCODE env var is not configured
let bootstrappedAdminHash: string | null = null;
let lastMailDiagnostic: string | null = null;
let smtpAuthFailureCache: { fingerprint: string; diagnostic: string } | null = null;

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
  acknowledgmentSent?: boolean;
  bookingDate?: string;
  bookingDateLabel?: string;
  bookingTime?: string;
  bookingTimezone?: string;
  bookingDuration?: string;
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
    host
      .replace(/^127\.0\.0\.1(:|$)/, "localhost$1")
      .replace(/:(80|443)$/, "");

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

function stripWrappingQuotes(value?: string): string {
  const trimmed = (value || "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeSmtpCredentials(): {
  user: string;
  pass: string;
  fingerprint: string;
} {
  const user = stripWrappingQuotes(process.env.COMPANY_EMAIL_USER);
  let pass = stripWrappingQuotes(process.env.COMPANY_EMAIL_PASS);
  // Normalize space- or hyphen-grouped 16-character Gmail App Passwords (e.g. "abcd efgh ijkl mnop")
  if (/^[a-z]{4}(?:[\s-]+[a-z]{4}){3}$/i.test(pass)) {
    pass = pass.replace(/[\s-]+/g, "");
  }
  const fingerprint =
    user && pass
      ? crypto.createHash("sha256").update(`${user}\0${pass}`, "utf8").digest("hex")
      : "";
  return { user, pass, fingerprint };
}

function isPlaceholderMailConfig(user?: string, pass?: string): boolean {
  if (!user || !pass) return true;
  const u = user.trim().toLowerCase();
  const p = pass.trim().toLowerCase();
  return (
    !u ||
    !p ||
    !isValidEmail(u) ||
    u === "your_company_email@gmail.com" ||
    p === "your_app_password" ||
    p === "my_app_password"
  );
}

function formatSafeSmtpDiagnostic(err: any): string {
  const code = String(err?.code || "");
  const responseCode = Number(err?.responseCode || 0);
  const msg = String(err?.message || "").toLowerCase();
  if (responseCode === 535 || code === "EAUTH" || msg.includes("username and password not accepted") || msg.includes("invalid login")) {
    return "Automated SMTP login was rejected by Gmail (535). Replace COMPANY_EMAIL_PASS in Settings > Secrets with a valid 16-character Gmail App Password for COMPANY_EMAIL_USER, or click Sign in with Google to send via Gmail.";
  }
  if (code === "ETIMEDOUT" || code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ESOCKET") {
    return `SMTP connection blocked or unreachable (${code}). Sign in with Google Workspace to dispatch emails via the Gmail API.`;
  }
  return `SMTP dispatch error${code ? ` (${code})` : ""}: check COMPANY_EMAIL_USER and COMPANY_EMAIL_PASS in Settings > Secrets.`;
}

function encodeMimeAlternativeEmail({
  to,
  replyTo,
  subject,
  plainText,
  html,
}: {
  to: string;
  replyTo?: string;
  subject: string;
  plainText: string;
  html: string;
}): string {
  const boundary = `riq_alt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
  const raw = [
    `To: ${sanitizeHeaderText(to, 200)}`,
    ...(replyTo ? [`Reply-To: ${sanitizeHeaderText(replyTo, 200)}`] : []),
    `Subject: ${sanitizeHeaderText(subject, 200)}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    plainText,
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    html,
    ``,
    `--${boundary}--`,
  ].join("\r\n");

  return Buffer.from(raw, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function dispatchLeadRecord({
  name,
  email,
  phone,
  service,
  details,
  source,
  clientAuthToken,
  skipAdminGmailRelay = false,
  booking,
}: {
  name?: string;
  email?: string;
  phone?: string;
  service?: string;
  details?: string;
  source: "chat" | "form";
  clientAuthToken?: string;
  skipAdminGmailRelay?: boolean;
  booking?: {
    date?: string;
    dateLabel?: string;
    time?: string;
    timezone?: string;
    duration?: string;
  };
}): Promise<{
  lead: CapturedLeadRecord;
  emailSent: boolean;
  acknowledgmentSent: boolean;
  emailDiagnostic: string | null;
  acknowledgmentLetter: AcknowledgmentLetterContent;
  deduplicated: boolean;
}> {
  const leadId = crypto.randomUUID();
  const referenceId = `RIQ-${leadId.slice(0, 8).toUpperCase()}`;
  const contactName = sanitizeHeaderText(name, 120) || "Prospective Client";
  const cleanEmail = sanitizeHeaderText(email, 160);
  const cleanPhone = sanitizeHeaderText(phone, 40);
  const contactIdentifier = cleanEmail || (cleanPhone ? `WhatsApp/Phone: ${cleanPhone}` : "not-provided");
  const serviceName = sanitizeHeaderText(service, 120) || "General Advisory";
  const cleanDetails = sanitizeBodyText(details, 3000) || "No specific details provided.";

  const cleanBookingDate = booking?.date ? sanitizeHeaderText(booking.date, 20) : undefined;
  const cleanBookingDateLabel = booking?.dateLabel ? sanitizeHeaderText(booking.dateLabel, 80) : undefined;
  const cleanBookingTime = booking?.time ? sanitizeHeaderText(booking.time, 30) : undefined;
  const cleanBookingTimezone = booking?.timezone ? sanitizeHeaderText(booking.timezone, 80) : undefined;
  const cleanBookingDuration = booking?.duration ? sanitizeHeaderText(booking.duration, 40) : undefined;

  const formDetails = [
    cleanDetails,
    cleanPhone && cleanEmail ? `Phone / WhatsApp: ${cleanPhone}` : null,
    `Source: ${source === "chat" ? "ReliabilityIQ AI Conversational Lead Capture" : "Website Consultation Form"}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const acknowledgmentLetter = buildAcknowledgmentLetter({
    referenceId,
    name: contactName,
    email: cleanEmail || contactIdentifier,
    phone: cleanPhone,
    service: serviceName,
    details: cleanDetails,
    submittedAt: new Date().toISOString(),
    bookingDateLabel: cleanBookingDateLabel,
    bookingTime: cleanBookingTime,
    bookingTimezone: cleanBookingTimezone,
    bookingDuration: cleanBookingDuration,
  });

  // Deduplicate identical recent captures from chat turns
  const duplicate = capturedLeads.find(
    (item) =>
      item.email.toLowerCase() === contactIdentifier.toLowerCase() &&
      item.service === serviceName &&
      Date.now() - new Date(item.date).getTime() < 5 * 60 * 1000
  );
  if (duplicate) {
    return {
      lead: duplicate,
      emailSent: duplicate.deliveredViaGmail,
      acknowledgmentSent: Boolean(duplicate.acknowledgmentSent),
      emailDiagnostic: lastMailDiagnostic,
      acknowledgmentLetter,
      deduplicated: true,
    };
  }

  let emailSent = skipAdminGmailRelay;
  let acknowledgmentSent = false;
  let emailDiagnostic: string | null = null;
  const safeAuthToken = sanitizeHeaderText(clientAuthToken, 2048);

  // 1. Direct Gmail API dispatch if Google OAuth token is provided
  if (safeAuthToken) {
    try {
      if (!skipAdminGmailRelay) {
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
          `Reference ID: ${referenceId}`,
          `Name: ${contactName}`,
          `Contact: ${contactIdentifier}`,
          ...(cleanPhone ? [`Phone / WhatsApp: ${cleanPhone}`] : []),
          `Service Stream: ${serviceName}`,
          ...(cleanBookingDateLabel && cleanBookingTime
            ? [`Requested Slot: ${cleanBookingDateLabel} at ${cleanBookingTime} (${cleanBookingTimezone || "UTC"})`]
            : []),
          `Submission Date: ${new Date().toLocaleString()}`,
          ``,
          `REQUIREMENTS & BRIEF:`,
          cleanDetails,
          ``,
          `=========================================`,
          `Delivered via ReliabilityIQ Ventures platform.`,
        ].join("\r\n");

        const base64Url = Buffer.from(rawEmail, "utf8")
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
          emailDiagnostic = `Gmail API dispatch failed: ${errJson?.error?.message || gmailRes.status}`;
          console.error("Gmail API Error:", errJson);
        }
      }

      // Send client acknowledgment letter via active Google OAuth token
      if (cleanEmail && isValidEmail(cleanEmail)) {
        const ackBase64Url = encodeMimeAlternativeEmail({
          to: cleanEmail,
          replyTo: "info@reliabilityiqventures.com",
          subject: acknowledgmentLetter.subject,
          plainText: acknowledgmentLetter.plainText,
          html: acknowledgmentLetter.html,
        });

        const ackGmailRes = await fetch("https://gmail.googleapis.com/v1/users/me/messages/send", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${safeAuthToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ raw: ackBase64Url }),
        });

        if (ackGmailRes.ok) {
          acknowledgmentSent = true;
        } else {
          const ackErrJson = await ackGmailRes.json().catch(() => ({}));
          console.warn("Gmail API client acknowledgment failed:", ackErrJson);
        }
      }
    } catch (gmailErr: any) {
      emailDiagnostic = `Gmail dispatch exception: ${gmailErr?.message || "Unknown error"}`;
      console.error("Failed to proxy Gmail dispatch:", gmailErr);
    }
  }

  // 2. Server SMTP (Nodemailer) dispatch for Admin notification + Client Acknowledgment Letter
  const { user: smtpUser, pass: smtpPass, fingerprint: smtpFingerprint } = normalizeSmtpCredentials();
  if (!isPlaceholderMailConfig(smtpUser, smtpPass) && (!emailSent || (cleanEmail && isValidEmail(cleanEmail) && !acknowledgmentSent))) {
    if (smtpAuthFailureCache && smtpAuthFailureCache.fingerprint === smtpFingerprint) {
      emailDiagnostic = smtpAuthFailureCache.diagnostic;
      lastMailDiagnostic = emailDiagnostic;
    } else {
      try {
        const transporter = nodemailer.createTransport({
          service: "gmail",
          auth: {
            user: smtpUser,
            pass: smtpPass,
          },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 12000,
        });

        const adminRecipients = Array.from(
          new Set(
            ["info@reliabilityiqventures.com", ...(isValidEmail(smtpUser) ? [smtpUser] : [])]
          )
        ).join(", ");

        if (!emailSent) {
          await transporter.sendMail({
            from: `"ReliabilityIQ Ventures" <${smtpUser}>`,
            to: adminRecipients,
            replyTo: isValidEmail(cleanEmail) ? cleanEmail : undefined,
            subject: sanitizeHeaderText(`[ReliabilityIQ ${source === "chat" ? "AI Lead" : "Inquiry"}] ${contactName} (${referenceId})`, 200),
            text: `You have received a new lead (${source})!\n\nReference ID: ${referenceId}\nName: ${contactName}\nContact: ${contactIdentifier}\nService: ${serviceName}\n${
              cleanBookingDateLabel && cleanBookingTime
                ? `Requested Slot: ${cleanBookingDateLabel} at ${cleanBookingTime} (${cleanBookingTimezone || "UTC"})\n`
                : ""
            }\nDetails:\n${formDetails}`,
          });
          emailSent = true;
        }

        if (cleanEmail && isValidEmail(cleanEmail) && !acknowledgmentSent) {
          await transporter.sendMail({
            from: `"ReliabilityIQ Ventures" <${smtpUser}>`,
            to: cleanEmail,
            replyTo: "info@reliabilityiqventures.com",
            subject: acknowledgmentLetter.subject,
            text: acknowledgmentLetter.plainText,
            html: acknowledgmentLetter.html,
          });
          acknowledgmentSent = true;
        }
        emailDiagnostic = null;
        lastMailDiagnostic = null;
        smtpAuthFailureCache = null;
      } catch (e: any) {
        const safeDiagnostic = formatSafeSmtpDiagnostic(e);
        emailDiagnostic = safeDiagnostic;
        lastMailDiagnostic = safeDiagnostic;
        const responseCode = Number(e?.responseCode || 0);
        if (responseCode === 535 || e?.code === "EAUTH") {
          smtpAuthFailureCache = { fingerprint: smtpFingerprint, diagnostic: safeDiagnostic };
        }
        console.info("[mail] Background SMTP unavailable; awaiting App Password or Gmail OAuth fallback:", safeDiagnostic);
      }
    }
  } else if (!emailSent && isPlaceholderMailConfig(smtpUser, smtpPass) && !safeAuthToken) {
    emailDiagnostic =
      "Email credentials (COMPANY_EMAIL_USER / COMPANY_EMAIL_PASS) are not configured or use placeholder values. Update Settings > Secrets or sign in with Google in the Admin Dashboard.";
    lastMailDiagnostic = emailDiagnostic;
  }

  const newLead: CapturedLeadRecord = {
    id: leadId,
    name: contactName,
    email: contactIdentifier,
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    service: serviceName,
    message: formDetails,
    date: new Date().toISOString(),
    source,
    deliveredViaGmail: emailSent,
    acknowledgmentSent,
    ...(cleanBookingDate ? { bookingDate: cleanBookingDate } : {}),
    ...(cleanBookingDateLabel ? { bookingDateLabel: cleanBookingDateLabel } : {}),
    ...(cleanBookingTime ? { bookingTime: cleanBookingTime } : {}),
    ...(cleanBookingTimezone ? { bookingTimezone: cleanBookingTimezone } : {}),
    ...(cleanBookingDuration ? { bookingDuration: cleanBookingDuration } : {}),
  };
  capturedLeads.push(newLead);

  return {
    lead: newLead,
    emailSent,
    acknowledgmentSent,
    emailDiagnostic,
    acknowledgmentLetter,
    deduplicated: false,
  };
}

// Helper to extract optional <riq_meta>{...}</riq_meta> payload from model response
function parseAdvisorResponse(rawText: string): {
  reply: string;
  meta: Record<string, any> | null;
} {
  const metaRegex = /<riq_meta>\s*([\s\S]*?)\s*<\/riq_meta>/i;
  const match = rawText.match(metaRegex);
  const cleanReply = rawText.replace(metaRegex, "").trim();
  if (!match?.[1]) {
    // Fallback if model returned raw JSON anyway
    try {
      const asJson = JSON.parse(rawText);
      if (asJson && typeof asJson === "object" && typeof asJson.reply === "string") {
        return { reply: asJson.reply.trim(), meta: asJson };
      }
    } catch {
      // Plain markdown response
    }
    return { reply: cleanReply, meta: null };
  }
  try {
    const parsedMeta = JSON.parse(match[1]);
    return { reply: cleanReply, meta: parsedMeta && typeof parsedMeta === "object" ? parsedMeta : null };
  } catch {
    return { reply: cleanReply, meta: null };
  }
}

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
    const { user: smtpUser, pass: smtpPass } = normalizeSmtpCredentials();
    res.setHeader("Cache-Control", "no-store");
    res.json({
      leads: capturedLeads,
      mailHealth: {
        smtpConfigured: !isPlaceholderMailConfig(smtpUser, smtpPass),
        lastDiagnostic: lastMailDiagnostic,
      },
    });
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

      // Normalize conversation turns for Gemini:
      // 1) Keep most recent 18 non-empty turns
      // 2) Drop leading assistant/model turns (Gemini requires contents to start with a user turn)
      // 3) Merge consecutive same-role messages so turns strictly alternate user <-> model
      const normalizedContents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
      for (const msg of messages.slice(-18)) {
        const cleanText = sanitizeBodyText(msg?.content, 4000);
        if (!cleanText) continue;
        const role: "user" | "model" =
          msg?.role === "assistant" || msg?.role === "model" ? "model" : "user";
        if (normalizedContents.length === 0 && role === "model") {
          continue;
        }
        const prev = normalizedContents[normalizedContents.length - 1];
        if (prev && prev.role === role) {
          prev.parts.push({ text: cleanText });
        } else {
          normalizedContents.push({ role, parts: [{ text: cleanText }] });
        }
      }

      if (normalizedContents.length === 0) {
        return res.status(400).json({ error: "Please enter a message before sending." });
      }

      const CHAT_TIMEOUT_MS = 45000;
      const PER_ATTEMPT_TIMEOUT_MS = 22000;
      const chatAbortController = new AbortController();
      let timedOut = false;
      const overallTimeoutHandle = setTimeout(() => {
        timedOut = true;
        chatAbortController.abort();
      }, CHAT_TIMEOUT_MS);

      const onClientDisconnect = () => {
        if (!res.writableEnded) {
          chatAbortController.abort();
        }
      };
      res.on("close", onClientDisconnect);

      const candidateModels = [
        { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW },
      ] as const;

      let rawText = "";
      let lastModelError: any = null;

      try {
        for (let i = 0; i < candidateModels.length; i++) {
          if (chatAbortController.signal.aborted) break;
          const candidate = candidateModels[i];
          const attemptController = new AbortController();
          let attemptTimedOut = false;

          const abortAttemptFromParent = () => attemptController.abort();
          chatAbortController.signal.addEventListener("abort", abortAttemptFromParent, { once: true });
          const attemptTimer = setTimeout(() => {
            attemptTimedOut = true;
            attemptController.abort();
          }, PER_ATTEMPT_TIMEOUT_MS);

          try {
            const stream = await ai.models.generateContentStream({
              model: candidate.model,
              contents: normalizedContents,
              config: {
                abortSignal: attemptController.signal,
                systemInstruction: RELIABILITY_IQ_SYSTEM_INSTRUCTION,
                maxOutputTokens: 900,
                thinkingConfig: {
                  thinkingLevel: candidate.thinkingLevel,
                },
              },
            });

            let streamed = "";
            for await (const chunk of stream) {
              if (attemptController.signal.aborted) break;
              if (chunk.text) streamed += chunk.text;
            }
            if (!streamed.trim()) {
              throw new Error(`Empty response stream from ${candidate.model}`);
            }
            rawText = streamed.trim();
            lastModelError = null;
            break;
          } catch (err: any) {
            if (attemptTimedOut && !chatAbortController.signal.aborted) {
              const stepTimeoutErr = new Error(`${candidate.model} timed out`);
              (stepTimeoutErr as any).status = 504;
              lastModelError = stepTimeoutErr;
            } else {
              lastModelError = err;
            }

            const status = Number(lastModelError?.status || lastModelError?.code);
            // Stop immediately on auth / invalid request errors or client disconnect
            if (chatAbortController.signal.aborted || status === 400 || status === 403) {
              break;
            }
            const canFailover =
              i < candidateModels.length - 1 &&
              (status === 429 || status === 500 || status === 503 || status === 504 || !status);
            if (!canFailover) {
              break;
            }
            console.warn(
              `Primary model ${candidate.model} unavailable (${status || lastModelError?.message || "error"}), failing over to ${candidateModels[i + 1].model}.`
            );
          } finally {
            clearTimeout(attemptTimer);
            chatAbortController.signal.removeEventListener("abort", abortAttemptFromParent);
          }
        }

        if (!rawText) {
          if (timedOut) {
            const timeoutErr = new Error("AI Advisor response timed out");
            (timeoutErr as any).status = 504;
            throw timeoutErr;
          }
          throw lastModelError || new Error("No response from AI model");
        }
      } finally {
        clearTimeout(overallTimeoutHandle);
        res.off("close", onClientDisconnect);
      }

      const { reply: parsedReply, meta: parsed } = parseAdvisorResponse(rawText);
      const replyText =
        parsedReply ||
        "Thank you for reaching out to ReliabilityIQ Ventures. How can I assist with your infrastructure or automation goals?";

      const extracted = parsed?.lead || {};
      const recentUserText = normalizedContents
        .filter((turn) => turn.role === "user")
        .map((turn) => turn.parts.map((p) => p.text).join(" "))
        .join(" ");
      const fallbackEmailMatch = recentUserText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      const resolvedEmail = isValidEmail(extracted.email)
        ? extracted.email
        : isValidEmail(fallbackEmailMatch?.[0])
          ? fallbackEmailMatch?.[0]
          : undefined;
      const resolvedPhone = isValidPhone(extracted.phone) ? extracted.phone : undefined;
      const hasReachableContact = Boolean(resolvedEmail || resolvedPhone);
      let savedLeadRecord: CapturedLeadRecord | null = null;
      let emailSent = false;

      if ((parsed?.leadCaptured || parsed?.leadStage === "captured") && hasReachableContact) {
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
          email: resolvedEmail,
          phone: resolvedPhone,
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
        text: replyText,
        leadCaptured: Boolean(savedLeadRecord),
        emailSent,
        capturedLead: savedLeadRecord
          ? {
              name: savedLeadRecord.name,
              email: resolvedEmail ? sanitizeHeaderText(resolvedEmail, 160) : undefined,
              phone: resolvedPhone ? sanitizeHeaderText(resolvedPhone, 40) : undefined,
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
      if (req.aborted && error?.name === "AbortError") {
        return;
      }
      const status = Number(error?.status || error?.code);
      if (status === 504 || error?.name === "AbortError") {
        console.warn("Chat endpoint request timed out or aborted.");
        if (!res.headersSent) {
          return res.status(504).json({
            error:
              "AI Advisor took too long to respond. Please try sending your question again or book a consultation directly.",
          });
        }
        return;
      }
      console.error("Error in chat endpoint:", status || "", error?.message || error);
      if (status === 400 || status === 403) {
        return res.status(status).json({
          error:
            "Unable to authenticate with the AI service. Please verify the API key in Settings > Secrets.",
        });
      }
      if (status === 429 || status === 503) {
        return res.status(status).json({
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
      const {
        name,
        email,
        phone,
        message,
        details,
        service,
        gmailToken,
        source,
        skipAdminGmailRelay,
        booking,
      } = req.body || {};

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
        skipAdminGmailRelay: Boolean(skipAdminGmailRelay),
        booking: booking && typeof booking === "object" ? booking : undefined,
      });

      res.json({
        success: true,
        emailSent: result.emailSent,
        deliveredViaGmail: result.emailSent,
        acknowledgmentSent: result.acknowledgmentSent,
        emailDiagnostic: result.emailDiagnostic,
        acknowledgmentLetter: result.acknowledgmentLetter,
        lead: result.lead,
        message: result.acknowledgmentSent
          ? "Consultation logged and acknowledgment letter emailed to client."
          : result.emailSent
            ? "Form submission delivered directly to info@reliabilityiqventures.com!"
            : "Lead captured in platform database (SMTP/Gmail dispatch pending configuration).",
      });
    } catch (error) {
      console.error("Error capturing lead:", error);
      res.status(500).json({ error: "Failed to capture lead" });
    }
  });

  // ---------------- Google Calendar Proxy Endpoints (Bearer OAuth Token) ----------------

  app.get("/api/calendar/events", cookieLimiter, verifySameOriginRequest, async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Missing Google Calendar authorization token." });
      }

      const timeMin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const calUrl = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
      calUrl.searchParams.set("timeMin", timeMin);
      calUrl.searchParams.set("singleEvents", "true");
      calUrl.searchParams.set("orderBy", "startTime");
      calUrl.searchParams.set("maxResults", "15");

      const gRes = await fetch(calUrl.toString(), {
        headers: { Authorization: authHeader },
      });
      const data = await gRes.json().catch(() => ({}));
      if (!gRes.ok) {
        return res.status(gRes.status).json({
          error: data?.error?.message || "Failed to retrieve Google Calendar events.",
        });
      }

      return res.json({ events: Array.isArray(data.items) ? data.items : [] });
    } catch (err: any) {
      console.error("Calendar GET error:", err?.message || err);
      return res.status(500).json({ error: "Unable to connect to Google Calendar API." });
    }
  });

  app.post("/api/calendar/events", leadLimiter, verifySameOriginRequest, async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ error: "Missing Google Calendar authorization token." });
      }

      const {
        summary,
        description,
        startDateTime,
        endDateTime,
        timeZone,
        attendeeEmail,
        attendeeName,
      } = req.body || {};

      const cleanSummary = sanitizeHeaderText(summary, 200);
      if (!cleanSummary || !startDateTime || !endDateTime) {
        return res.status(400).json({ error: "Event summary, start time, and end time are required." });
      }

      const cleanTimeZone = sanitizeHeaderText(timeZone, 80) || "Africa/Lagos";
      const eventPayload: Record<string, any> = {
        summary: cleanSummary,
        description: sanitizeBodyText(description, 4000),
        start: {
          dateTime: String(startDateTime),
          timeZone: cleanTimeZone,
        },
        end: {
          dateTime: String(endDateTime),
          timeZone: cleanTimeZone,
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: "email", minutes: 24 * 60 },
            { method: "popup", minutes: 30 },
          ],
        },
      };

      if (isValidEmail(attendeeEmail)) {
        eventPayload.attendees = [
          {
            email: sanitizeHeaderText(attendeeEmail, 160),
            ...(attendeeName ? { displayName: sanitizeHeaderText(attendeeName, 120) } : {}),
          },
        ];
      }

      const calEndpoint = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
      if (eventPayload.attendees) {
        calEndpoint.searchParams.set("sendUpdates", "all");
      }

      const gRes = await fetch(calEndpoint.toString(), {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(eventPayload),
      });

      const data = await gRes.json().catch(() => ({}));
      if (!gRes.ok) {
        return res.status(gRes.status).json({
          error: data?.error?.message || "Google Calendar rejected the event request.",
        });
      }

      return res.json({ success: true, event: data });
    } catch (err: any) {
      console.error("Calendar POST error:", err?.message || err);
      return res.status(500).json({ error: "Unable to create Google Calendar event." });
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
