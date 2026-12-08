import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Cookie, ShieldCheck, SlidersHorizontal, X, Check, Lock } from 'lucide-react';

export interface CookiePreferencesState {
  necessary: true;
  preferences: boolean;
  analytics: boolean;
}

const DEFAULT_PREFERENCES: CookiePreferencesState = {
  necessary: true,
  preferences: true,
  analytics: false,
};

export const openCookieSettings = () => {
  window.dispatchEvent(new CustomEvent('riq:open-cookie-settings'));
};

export const CookieConsent: React.FC = () => {
  const [loaded, setLoaded] = useState(false);
  const [showBanner, setShowBanner] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<CookiePreferencesState>(DEFAULT_PREFERENCES);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/cookies/status', {
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.preferences) {
        setPrefs({
          necessary: true,
          preferences: Boolean(data.preferences.preferences),
          analytics: Boolean(data.preferences.analytics),
        });
      }
      setShowBanner(!data?.consented);
    } catch {
      // Keep UI quiet if status probe is transient
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchStatus();

    const handleOpen = () => {
      setSaveMessage(null);
      setShowModal(true);
    };
    window.addEventListener('riq:open-cookie-settings', handleOpen);
    return () => window.removeEventListener('riq:open-cookie-settings', handleOpen);
  }, [fetchStatus]);

  const persistPreferences = async (next: CookiePreferencesState) => {
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch('/api/cookies/preferences', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          preferences: next.preferences,
          analytics: next.analytics,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const saved: CookiePreferencesState = {
          necessary: true,
          preferences: Boolean(data?.preferences?.preferences),
          analytics: Boolean(data?.preferences?.analytics),
        };
        setPrefs(saved);
        setShowBanner(false);
        setShowModal(false);
        window.dispatchEvent(new CustomEvent('riq:consent-updated', { detail: saved }));
      } else {
        setSaveMessage('Unable to save cookie preferences right now.');
      }
    } catch {
      setSaveMessage('Network error while saving preferences.');
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return null;

  return (
    <>
      {/* Compact Floating Liquid-Glass Consent Bar (bottom-left, clears right-side widgets) */}
      <AnimatePresence>
        {showBanner && !showModal && (
          <motion.aside
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-label="Cookie consent"
            className="fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-[400px] z-[95] frosted-panel-elevated rounded-[24px] p-5 overflow-hidden"
          >
            <div aria-hidden="true" className="absolute inset-0 glass-reflection" />
            <div className="relative z-10 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-accent/15 border border-accent/25 text-accent flex items-center justify-center shrink-0">
                    <Cookie size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-text-primary leading-tight">
                      Cookies &amp; Privacy Controls
                    </h3>
                    <p className="text-[11px] font-mono text-accent/90 mt-0.5 flex items-center gap-1">
                      <ShieldCheck size={11} /> Encrypted HttpOnly Session Cookies
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => persistPreferences({ necessary: true, preferences: false, analytics: false })}
                  aria-label="Continue with essential cookies only"
                  className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-white/40 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <p className="text-xs text-text-secondary leading-relaxed">
                We use strictly necessary signed cookies to protect forms and sessions, plus optional cookies for UI preferences and privacy-respecting analytics.
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => persistPreferences({ necessary: true, preferences: true, analytics: true })}
                  className="crystal-button !px-4 !py-2 !text-xs flex-1 justify-center cursor-pointer disabled:opacity-60"
                >
                  Accept All
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => persistPreferences({ necessary: true, preferences: false, analytics: false })}
                  className="frosted-panel liquid-hover-sheen px-3.5 py-2 rounded-full text-xs font-semibold text-text-primary hover:border-accent/50 transition-all cursor-pointer disabled:opacity-60"
                >
                  Essential Only
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setShowModal(true)}
                  className="frosted-panel px-3 py-2 rounded-full text-xs font-semibold text-accent hover:bg-accent/10 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <SlidersHorizontal size={12} />
                  <span>Customize</span>
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Granular Cookie Preferences Modal */}
      <AnimatePresence>
        {showModal && (
          <div
            className="fixed inset-0 z-[140] flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cookie-modal-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowModal(false)}
              className="absolute inset-0 bg-[#07142b]/45 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.97 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full max-w-lg frosted-panel-elevated rounded-t-[28px] sm:rounded-[28px] p-6 sm:p-7 overflow-hidden max-h-[90vh] overflow-y-auto"
            >
              <div aria-hidden="true" className="absolute inset-0 glass-reflection" />
              <div className="relative z-10 space-y-5">
                <div className="flex items-start justify-between gap-4 pb-4 border-b border-border-subtle">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-accent/15 border border-accent/25 text-accent flex items-center justify-center shrink-0">
                      <ShieldCheck size={20} />
                    </div>
                    <div>
                      <h2 id="cookie-modal-title" className="text-lg font-extrabold text-text-primary">
                        Cookie &amp; Privacy Preferences
                      </h2>
                      <p className="text-xs text-text-secondary mt-0.5">
                        Signed, partitioned HttpOnly cookies scoped strictly to this origin.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    aria-label="Close cookie settings"
                    className="w-9 h-9 rounded-full frosted-panel flex items-center justify-center text-text-primary hover:text-accent cursor-pointer shrink-0"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="space-y-3">
                  {/* Strictly Necessary */}
                  <div className="frosted-panel rounded-2xl p-4 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Lock size={13} className="text-accent" />
                        <span className="text-sm font-bold text-text-primary">Strictly Necessary &amp; Security</span>
                      </div>
                      <p className="text-xs text-text-secondary leading-relaxed">
                        Required for request integrity, HMAC-signed visitor session security, rate-limit protection, and admin authentication.
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-semibold">
                      <Check size={11} /> Always On
                    </span>
                  </div>

                  {/* Preferences */}
                  <label className="frosted-panel rounded-2xl p-4 flex items-start justify-between gap-4 cursor-pointer">
                    <div className="space-y-1">
                      <span className="text-sm font-bold text-text-primary block">Interface Preferences</span>
                      <p className="text-xs text-text-secondary leading-relaxed">
                        Remembers your visual theme, floating dock positions, and saved consultation workflow preferences.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.preferences}
                      onChange={(e) => setPrefs((p) => ({ ...p, preferences: e.target.checked }))}
                      className="mt-1 h-4 w-4 accent-[#1d6ce0] rounded cursor-pointer shrink-0"
                    />
                  </label>

                  {/* Analytics */}
                  <label className="frosted-panel rounded-2xl p-4 flex items-start justify-between gap-4 cursor-pointer">
                    <div className="space-y-1">
                      <span className="text-sm font-bold text-text-primary block">Service Diagnostics &amp; Analytics</span>
                      <p className="text-xs text-text-secondary leading-relaxed">
                        Enables anonymized service engagement insights so we can improve consultation workflows without third-party ad tracking.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={prefs.analytics}
                      onChange={(e) => setPrefs((p) => ({ ...p, analytics: e.target.checked }))}
                      className="mt-1 h-4 w-4 accent-[#1d6ce0] rounded cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                {saveMessage && (
                  <p className="text-xs text-red-500 font-medium">{saveMessage}</p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => persistPreferences({ necessary: true, preferences: false, analytics: false })}
                    className="frosted-panel px-4 py-2.5 rounded-full text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Essential Only
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => persistPreferences(prefs)}
                    className="frosted-panel px-4 py-2.5 rounded-full text-xs font-semibold text-accent border-accent/40 hover:bg-accent/10 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Save Preferences
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => persistPreferences({ necessary: true, preferences: true, analytics: true })}
                    className="crystal-button !px-5 !py-2.5 !text-xs cursor-pointer disabled:opacity-60"
                  >
                    Accept All
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
