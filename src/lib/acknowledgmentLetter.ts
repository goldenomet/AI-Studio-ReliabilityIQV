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
  recipientPhone?: string;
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
    telephoneDisplay: string;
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
  telephoneDisplay: "+234 907 593 4287  -  +234 906 539 4605",
  address: "Ipaja District, Lagos State, Nigeria",
  website: "https://reliabilityiq.com",
};

export function buildAcknowledgmentLetter(
  input: AcknowledgmentLetterInput
): AcknowledgmentLetterContent {
  const referenceId = cleanLine(input.referenceId, 40) || `RIQ-${Date.now().toString(36).toUpperCase()}`;
  const recipientName = cleanLine(input.name, 120) || "Valued Client";
  const recipientEmail = cleanLine(input.email, 160) || "client@company.com";
  const recipientPhone = cleanLine(input.phone, 40) || undefined;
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
  const cleanBookingDuration = cleanLine(input.bookingDuration, 40);
  const normalizedDurationToken = cleanBookingDuration ? `(${cleanBookingDuration})` : "";
  const serviceAlreadyHasDuration =
    Boolean(normalizedDurationToken) && serviceStream.includes(normalizedDurationToken);
  const scheduledSlotLabel = hasBookingSlot
    ? [
        cleanLine(input.bookingDateLabel, 80),
        cleanLine(input.bookingTime, 30),
        normalizedDurationToken || null,
        input.bookingTimezone ? `— ${cleanLine(input.bookingTimezone, 80)}` : null,
      ]
        .filter(Boolean)
        .join(" ")
    : null;

  const subjectService =
    normalizedDurationToken && !serviceAlreadyHasDuration
      ? `${serviceStream} ${normalizedDurationToken}`
      : serviceStream;
  const subject = `Official Acknowledgment — ${subjectService} (${referenceId})`;

  const plainTextLines = [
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
    ...(recipientPhone ? [`- Phone / WhatsApp: ${recipientPhone}`] : []),
    `- Inquiry Notes: ${summaryDetails}`,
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
    `Email: ${COMPANY_SIGNATURE.email} | Telephone/WhatsApp: `,
    `${COMPANY_SIGNATURE.telephoneDisplay}`,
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
        Thank you for contacting <strong>ReliabilityIQ Ventures</strong>. This letter formally acknowledges receipt of your ${
          hasBookingSlot ? "consultation booking" : "project inquiry"
        } regarding <strong>&ldquo;${escapeHtml(serviceStream)}&rdquo;</strong>.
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
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#344e78;margin-bottom:8px;">Summary of Your Submission</div>
        <p style="margin:0 0 6px;"><strong>Reference ID:</strong> ${escapeHtml(referenceId)}</p>
        <p style="margin:0 0 6px;"><strong>Service Stream:</strong> ${escapeHtml(serviceStream)}</p>
        ${
          recipientPhone
            ? `<p style="margin:0 0 6px;"><strong>Phone / WhatsApp:</strong> ${escapeHtml(recipientPhone)}</p>`
            : ""
        }
        <p style="margin:0;"><strong>Inquiry Notes:</strong> ${escapeHtml(summaryDetails).replace(/\n/g, "<br/>")}</p>
      </div>
      <div style="margin:0 0 18px;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#0f2547;margin-bottom:4px;">Next Steps</div>
        <p style="margin:0;">
          Our engineering advisory team is reviewing your technical requirements and will confirm calendar logistics or follow up within <strong>24 hours</strong>. For urgent coordination, please reach us directly on WhatsApp at <strong>${escapeHtml(COMPANY_SIGNATURE.phone)}</strong>.
        </p>
      </div>
      <p style="margin:0;">Warm regards,</p>
    </div>
    <div style="padding:20px 28px;background:#f3f7ff;border-top:2px solid #dbe7fb;">
      <div style="font-size:14px;font-weight:800;color:#0f2547;">${escapeHtml(COMPANY_SIGNATURE.team)}</div>
      <div style="font-size:13px;font-weight:700;color:#1d6ce0;margin-top:2px;">${escapeHtml(COMPANY_SIGNATURE.company)}</div>
      <div style="font-size:12px;font-style:italic;color:#4a6491;margin-top:4px;">${escapeHtml(COMPANY_SIGNATURE.tagline)}</div>
      <div style="font-size:12px;color:#344e78;margin-top:10px;line-height:1.65;">
        Email: <a href="mailto:${escapeHtml(COMPANY_SIGNATURE.email)}" style="color:#1d6ce0;text-decoration:none;">${escapeHtml(COMPANY_SIGNATURE.email)}</a> &nbsp;|&nbsp; Telephone/WhatsApp:<br/>
        ${escapeHtml(COMPANY_SIGNATURE.telephoneDisplay)}<br/>
        Address: ${escapeHtml(COMPANY_SIGNATURE.address)}<br/>
        Web: <a href="${escapeHtml(COMPANY_SIGNATURE.website)}" style="color:#1d6ce0;text-decoration:none;">${escapeHtml(COMPANY_SIGNATURE.website)}</a>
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
    ...(recipientPhone ? { recipientPhone } : {}),
    serviceStream,
    scheduledSlotLabel,
    summaryDetails,
    plainText,
    html,
    signature: COMPANY_SIGNATURE,
  };
}
