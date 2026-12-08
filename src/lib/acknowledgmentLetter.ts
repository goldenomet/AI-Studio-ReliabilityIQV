export interface AcknowledgmentLetterInput {
  referenceId?: string;
  name?: string;
  email?: string;
  phone?: string;
  service?: string;
  details?: string;
  submittedAt?: string;
  bookingDateLabel?: string;
  bookingTime?: string;
  bookingTimezone?: string;
  bookingDuration?: string;
}

export interface AcknowledgmentLetterContent {
  referenceId: string;
  subject: string;
  submittedAtLabel: string;
  recipientName: string;
  recipientEmail: string;
  serviceStream: string;
  scheduledSlotLabel: string | null;
  summaryDetails: string;
  plainText: string;
  html: string;
  signature: {
    team: string;
    company: string;
    tagline: string;
    email: string;
    phone: string;
    address: string;
    website: string;
  };
}

const cleanLine = (val?: string, maxLen = 200): string =>
  String(val ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);

const escapeHtml = (val: string): string =>
  val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const COMPANY_SIGNATURE = {
  team: "Client Engineering Advisory Team",
  company: "ReliabilityIQ Ventures",
  tagline: "Optimizing mission-critical digital infrastructure from Lagos to the world.",
  email: "info@reliabilityiqventures.com",
  phone: "+234 907 593 4287",
  address: "Ipaja District, Lagos State, Nigeria",
  website: "https://reliabilityiq.com",
};

export function buildAcknowledgmentLetter(
  input: AcknowledgmentLetterInput
): AcknowledgmentLetterContent {
  const referenceId = cleanLine(input.referenceId, 40) || `RIQ-${Date.now().toString(36).toUpperCase()}`;
  const recipientName = cleanLine(input.name, 120) || "Valued Client";
  const recipientEmail = cleanLine(input.email, 160) || "client@company.com";
  const serviceStream = cleanLine(input.service, 140) || "General Technical Advisory";
  const summaryDetails = String(input.details ?? "")
    .replace(/\0/g, "")
    .trim()
    .slice(0, 1800) || "Consultation and technical assessment request.";

  const submittedAtDate = input.submittedAt ? new Date(input.submittedAt) : new Date();
  const submittedAtLabel = Number.isNaN(submittedAtDate.getTime())
    ? new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })
    : submittedAtDate.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

  const hasBookingSlot = Boolean(input.bookingDateLabel && input.bookingTime);
  const scheduledSlotLabel = hasBookingSlot
    ? [
        cleanLine(input.bookingDateLabel, 80),
        cleanLine(input.bookingTime, 30),
        input.bookingDuration ? `(${cleanLine(input.bookingDuration, 40)})` : null,
        input.bookingTimezone ? `— ${cleanLine(input.bookingTimezone, 80)}` : null,
      ]
        .filter(Boolean)
        .join(" ")
    : null;

  const subject = `[ReliabilityIQ Ventures] Official Acknowledgment — ${serviceStream} (${referenceId})`;

  const plainTextLines = [
    `RELIABILITYIQ VENTURES — OFFICIAL ACKNOWLEDGMENT LETTER`,
    `Reference ID: ${referenceId}`,
    `Date Issued: ${submittedAtLabel}`,
    `============================================================`,
    ``,
    `Dear ${recipientName},`,
    ``,
    `Thank you for contacting ReliabilityIQ Ventures. This letter formally acknowledges receipt of your ${
      hasBookingSlot ? "consultation booking" : "project inquiry"
    } regarding "${serviceStream}".`,
    ``,
    ...(scheduledSlotLabel
      ? [`Requested Consultation Slot:`, `${scheduledSlotLabel}`, ``]
      : []),
    `Summary of Your Submission:`,
    `- Reference ID: ${referenceId}`,
    `- Service Stream: ${serviceStream}`,
    ...(input.phone ? [`- Phone / WhatsApp: ${cleanLine(input.phone, 40)}`] : []),
    `- Received On: ${submittedAtLabel}`,
    `- Inquiry Notes:`,
    `  ${summaryDetails}`,
    ``,
    `Next Steps:`,
    `Our engineering advisory team is reviewing your technical requirements and will confirm calendar logistics or follow up within 24 hours. For urgent coordination, please reach us directly on WhatsApp at ${COMPANY_SIGNATURE.phone}.`,
    ``,
    `Warm regards,`,
    ``,
    `------------------------------------------------------------`,
    `${COMPANY_SIGNATURE.team}`,
    `${COMPANY_SIGNATURE.company}`,
    `${COMPANY_SIGNATURE.tagline}`,
    `Email: ${COMPANY_SIGNATURE.email} | WhatsApp: ${COMPANY_SIGNATURE.phone}`,
    `Address: ${COMPANY_SIGNATURE.address}`,
    `Web: ${COMPANY_SIGNATURE.website}`,
    `------------------------------------------------------------`,
  ];

  const plainText = plainTextLines.join("\r\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:24px;background-color:#eef4ff;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#0f2547;">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #cbdcf8;box-shadow:0 12px 32px rgba(15,37,71,0.08);">
    <div style="background:linear-gradient(135deg,#1d6ce0,#0ea5e9);padding:24px 28px;color:#ffffff;">
      <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:0.88;font-weight:700;">Official Acknowledgment Letter</div>
      <div style="font-size:22px;font-weight:800;margin-top:6px;">ReliabilityIQ Ventures</div>
      <div style="font-size:12px;opacity:0.9;margin-top:4px;">Ref: ${escapeHtml(referenceId)} &middot; ${escapeHtml(submittedAtLabel)}</div>
    </div>
    <div style="padding:28px;font-size:14px;line-height:1.65;color:#1e3557;">
      <p style="margin:0 0 16px;">Dear <strong>${escapeHtml(recipientName)}</strong>,</p>
      <p style="margin:0 0 16px;">
        Thank you for reaching out to <strong>ReliabilityIQ Ventures</strong>. We are pleased to confirm receipt of your ${
          hasBookingSlot ? "consultation booking" : "inquiry"
        } for <strong>${escapeHtml(serviceStream)}</strong>.
      </p>
      ${
        scheduledSlotLabel
          ? `<div style="margin:0 0 18px;padding:14px 16px;background:#f0f7ff;border-left:4px solid #1d6ce0;border-radius:8px;">
               <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1d6ce0;">Requested Consultation Slot</div>
               <div style="font-size:14px;font-weight:700;color:#0f2547;margin-top:4px;">${escapeHtml(scheduledSlotLabel)}</div>
             </div>`
          : ""
      }
      <div style="margin:0 0 20px;padding:16px;background:#f8fbff;border:1px solid #dbe7fb;border-radius:10px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#344e78;margin-bottom:8px;">Submission Summary</div>
        <p style="margin:0 0 6px;"><strong>Reference ID:</strong> ${escapeHtml(referenceId)}</p>
        <p style="margin:0 0 6px;"><strong>Service Stream:</strong> ${escapeHtml(serviceStream)}</p>
        ${
          input.phone
            ? `<p style="margin:0 0 6px;"><strong>Phone / WhatsApp:</strong> ${escapeHtml(cleanLine(input.phone, 40))}</p>`
            : ""
        }
        <p style="margin:0;"><strong>Details:</strong><br/>${escapeHtml(summaryDetails).replace(/\n/g, "<br/>")}</p>
      </div>
      <p style="margin:0 0 18px;">
        Our engineering advisory team is reviewing your request and will follow up within <strong>24 hours</strong> to confirm your session details. For immediate assistance, reply to this letter or message us on WhatsApp at <strong>${escapeHtml(COMPANY_SIGNATURE.phone)}</strong>.
      </p>
      <p style="margin:0;">Warm regards,</p>
    </div>
    <div style="padding:20px 28px;background:#f3f7ff;border-top:2px solid #dbe7fb;">
      <div style="font-size:14px;font-weight:800;color:#0f2547;">${escapeHtml(COMPANY_SIGNATURE.team)}</div>
      <div style="font-size:13px;font-weight:700;color:#1d6ce0;margin-top:2px;">${escapeHtml(COMPANY_SIGNATURE.company)}</div>
      <div style="font-size:12px;font-style:italic;color:#4a6491;margin-top:4px;">${escapeHtml(COMPANY_SIGNATURE.tagline)}</div>
      <div style="font-size:12px;color:#344e78;margin-top:10px;line-height:1.6;">
        Email: <a href="mailto:${escapeHtml(COMPANY_SIGNATURE.email)}" style="color:#1d6ce0;text-decoration:none;">${escapeHtml(COMPANY_SIGNATURE.email)}</a> &nbsp;|&nbsp; WhatsApp: ${escapeHtml(COMPANY_SIGNATURE.phone)}<br/>
        Headquarters: ${escapeHtml(COMPANY_SIGNATURE.address)} &nbsp;|&nbsp; ${escapeHtml(COMPANY_SIGNATURE.website)}
      </div>
    </div>
  </div>
</body>
</html>`;

  return {
    referenceId,
    subject,
    submittedAtLabel,
    recipientName,
    recipientEmail,
    serviceStream,
    scheduledSlotLabel,
    summaryDetails,
    plainText,
    html,
    signature: COMPANY_SIGNATURE,
  };
}
