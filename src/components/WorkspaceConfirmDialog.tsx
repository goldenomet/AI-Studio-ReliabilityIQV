import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Calendar, Mail, AlertCircle, Loader2, X } from 'lucide-react';

interface WorkspaceConfirmDialogProps {
  isOpen: boolean;
  type: 'calendar' | 'email';
  title: string;
  description: string;
  details: Array<{ label: string; value: string }>;
  confirmLabel: string;
  isProcessing?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const WorkspaceConfirmDialog: React.FC<WorkspaceConfirmDialogProps> = ({
  isOpen,
  type,
  title,
  description,
  details,
  confirmLabel,
  isProcessing = false,
  onConfirm,
  onCancel,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !isProcessing && onCancel()}
          className="fixed inset-0 z-[95] bg-[#07142b]/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md frosted-panel-elevated rounded-2xl p-6 shadow-2xl border border-white/60 dark:border-blue-300/25 relative"
          >
            <button
              type="button"
              disabled={isProcessing}
              onClick={onCancel}
              aria-label="Cancel action"
              className="absolute top-4 right-4 w-8 h-8 rounded-full frosted-panel flex items-center justify-center text-text-secondary hover:text-text-primary cursor-pointer disabled:opacity-50"
            >
              <X size={15} />
            </button>

            <div className="flex items-start gap-3.5 mb-4 pr-8">
              <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/25 text-accent flex items-center justify-center shrink-0">
                {type === 'calendar' ? <Calendar size={20} /> : <Mail size={20} />}
              </div>
              <div>
                <h3 className="text-base font-bold text-text-primary leading-snug">{title}</h3>
                <p className="text-xs text-text-secondary mt-1 leading-relaxed">{description}</p>
              </div>
            </div>

            <div className="rounded-xl bg-sky-50/75 dark:bg-white/5 border border-border-subtle p-3.5 space-y-2 mb-5 text-xs">
              {details.map((item) => (
                <div key={item.label} className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-3">
                  <span className="font-semibold text-text-secondary shrink-0">{item.label}:</span>
                  <span className="text-text-primary font-medium sm:text-right break-words">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-text-secondary mb-5">
              <AlertCircle size={13} className="text-accent shrink-0" />
              <span>
                {type === 'calendar'
                  ? 'This will create an event on your connected Google Calendar.'
                  : 'This will send an email from your connected Gmail account.'}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isProcessing}
                onClick={onCancel}
                className="px-4 py-2 rounded-xl frosted-panel text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessing}
                onClick={onConfirm}
                className="px-4 py-2 rounded-xl crystal-button text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isProcessing && <Loader2 size={13} className="animate-spin" />}
                <span>{confirmLabel}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
