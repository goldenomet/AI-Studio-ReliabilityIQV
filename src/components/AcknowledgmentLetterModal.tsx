import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Mail, Calendar, ShieldCheck, Copy, Check } from 'lucide-react';
import { AcknowledgmentLetterContent } from '../lib/acknowledgmentLetter';

interface AcknowledgmentLetterModalProps {
  isOpen: boolean;
  onClose: () => void;
  letter: AcknowledgmentLetterContent | null;
  deliveryNote?: string | null;
}

export const AcknowledgmentLetterModal: React.FC<AcknowledgmentLetterModalProps> = ({
  isOpen,
  onClose,
  letter,
  deliveryNote,
}) => {
  const [copied, setCopied] = React.useState(false);

  if (!letter) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(letter.plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[90] bg-[#07142b]/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl frosted-panel-elevated rounded-3xl overflow-hidden shadow-2xl border border-white/60 dark:border-blue-300/25 my-8"
          >
            {/* Modal Top Bar */}
            <div className="bg-gradient-to-r from-[#1d6ce0] via-[#2563eb] to-[#0ea5e9] px-6 py-4 text-white flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/80 font-semibold">
                  Official Client Correspondence
                </p>
                <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
                  Acknowledgment Letter Preview
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copied ? 'Copied' : 'Copy Text'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close letter preview"
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-7 max-h-[75vh] overflow-y-auto space-y-5 bg-white/80 dark:bg-[#0b1b3a]/90 text-text-primary">
              {deliveryNote && (
                <div className="px-4 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30 text-xs text-text-secondary flex items-center gap-2">
                  <Mail size={14} className="text-accent shrink-0" />
                  <span>{deliveryNote}</span>
                </div>
              )}

              {/* Letter Envelope Header */}
              <div className="rounded-2xl border border-border-subtle bg-white/90 dark:bg-[#0e2249]/90 p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border-subtle">
                  <div>
                    <div className="text-xs font-mono uppercase tracking-widest text-accent font-bold">
                      ReliabilityIQ Ventures
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      To: <strong className="text-text-primary">{letter.recipientName}</strong> ({letter.recipientEmail})
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      Subject: <span className="font-medium text-text-primary">{letter.subject}</span>
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-mono text-text-secondary">
                    <div>Ref: {letter.referenceId}</div>
                    <div>{letter.submittedAtLabel}</div>
                  </div>
                </div>

                {/* Letter Body */}
                <div className="space-y-3.5 text-sm leading-relaxed text-text-primary">
                  <p>
                    Dear <strong>{letter.recipientName}</strong>,
                  </p>
                  <p className="text-text-secondary">
                    Thank you for contacting <strong className="text-text-primary">ReliabilityIQ Ventures</strong>. This letter formally acknowledges receipt of your{' '}
                    {letter.scheduledSlotLabel ? 'consultation booking' : 'project inquiry'} regarding{' '}
                    <strong className="text-accent">&ldquo;{letter.serviceStream}&rdquo;</strong>.
                  </p>

                  {letter.scheduledSlotLabel && (
                    <div className="p-3.5 rounded-xl bg-accent/10 border-l-4 border-accent">
                      <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-accent font-bold">
                        <Calendar size={13} />
                        <span>Requested Consultation Slot</span>
                      </div>
                      <p className="text-sm font-bold text-text-primary mt-1">
                        {letter.scheduledSlotLabel}
                      </p>
                    </div>
                  )}

                  <div className="p-4 rounded-xl bg-sky-50/75 dark:bg-white/5 border border-border-subtle text-xs space-y-1.5">
                    <div className="font-mono uppercase tracking-wider text-[10px] font-bold text-text-secondary">
                      Summary of Your Submission
                    </div>
                    <div>
                      <strong className="text-text-primary">Reference ID:</strong>{' '}
                      <span className="text-text-secondary">{letter.referenceId}</span>
                    </div>
                    <div>
                      <strong className="text-text-primary">Service Stream:</strong>{' '}
                      <span className="text-text-secondary">{letter.serviceStream}</span>
                    </div>
                    {letter.recipientPhone && (
                      <div>
                        <strong className="text-text-primary">Phone / WhatsApp:</strong>{' '}
                        <span className="text-text-secondary">{letter.recipientPhone}</span>
                      </div>
                    )}
                    <div className="whitespace-pre-line">
                      <strong className="text-text-primary">Inquiry Notes:</strong>{' '}
                      <span className="text-text-secondary">{letter.summaryDetails}</span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-xs font-bold uppercase tracking-wider text-text-primary">
                      Next Steps
                    </div>
                    <p className="text-text-secondary">
                      Our engineering advisory team is reviewing your technical requirements and will confirm calendar logistics or follow up within{' '}
                      <strong className="text-text-primary">24 hours</strong>. For urgent coordination, please reach us directly on WhatsApp at{' '}
                      <strong className="text-text-primary">{letter.signature.phone}</strong>.
                    </p>
                  </div>

                  <p className="pt-1">Warm regards,</p>
                </div>

                {/* Official Company Signature Footer */}
                <div className="mt-4 pt-4 border-t-2 border-accent/25 bg-sky-50/50 dark:bg-white/[0.03] -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 py-4 rounded-b-2xl">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <div className="text-sm font-extrabold text-text-primary">
                        {letter.signature.team}
                      </div>
                      <div className="text-xs font-bold text-accent mt-0.5">
                        {letter.signature.company}
                      </div>
                      <div className="text-[11px] italic text-text-secondary mt-1">
                        {letter.signature.tagline}
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-accent/10 text-accent text-[10px] font-mono font-semibold">
                      <ShieldCheck size={12} />
                      <span>Verified Company Signature</span>
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-border-subtle text-[11px] text-text-secondary space-y-1">
                    <div>
                      Email: {letter.signature.email} &nbsp;|&nbsp; Telephone/WhatsApp:{' '}
                      <span className="font-medium text-text-primary">{letter.signature.telephoneDisplay}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>Address: {letter.signature.address}</span>
                      <span>Web: {letter.signature.website}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
