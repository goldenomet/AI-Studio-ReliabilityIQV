import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  Lock,
  Search,
  Mail,
  Calendar,
  User,
  FileText,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Send,
  LogOut,
  ShieldCheck,
  KeyRound,
  ExternalLink,
  Clock,
  Globe,
} from 'lucide-react';
import {
  signInWithGmail,
  sendAcknowledgmentLetterViaGmail,
  logoutGmail,
  initGmailAuth,
  listUpcomingCalendarEvents,
  createCalendarBookingEvent,
  buildBookingDateTimeWindow,
  CalendarEventItem,
} from '../lib/gmail';
import {
  buildAcknowledgmentLetter,
  AcknowledgmentLetterContent,
} from '../lib/acknowledgmentLetter';
import { AcknowledgmentLetterModal } from './AcknowledgmentLetterModal';
import { GoogleSignInButton } from './GoogleSignInButton';
import { WorkspaceConfirmDialog } from './WorkspaceConfirmDialog';
import { User as FirebaseUser } from 'firebase/auth';

interface Lead {
  id: string;
  name: string;
  email: string;
  phone?: string;
  service: string;
  message: string;
  date: string;
  deliveredViaGmail?: boolean;
  acknowledgmentSent?: boolean;
  bookingDate?: string;
  bookingDateLabel?: string;
  bookingTime?: string;
  bookingTimezone?: string;
  bookingDuration?: string;
}

interface MailHealth {
  smtpConfigured: boolean;
  lastDiagnostic: string | null;
}

type PendingWorkspaceAction =
  | { kind: 'calendar'; lead: Lead }
  | { kind: 'email'; lead: Lead; letter: AcknowledgmentLetterContent }
  | { kind: 'sample-email'; letter: AcknowledgmentLetterContent }
  | null;

export const AdminPanel = () => {
  const [checkingSession, setCheckingSession] = useState(true);
  const [isConfigured, setIsConfigured] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [mailHealth, setMailHealth] = useState<MailHealth | null>(null);
  const [loading, setLoading] = useState(false);

  // Google Workspace OAuth (Gmail + Calendar) State
  const [gmailUser, setGmailUser] = useState<FirebaseUser | null>(null);
  const [gmailToken, setGmailToken] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [actionStatus, setActionStatus] = useState<string | null>(null);

  // Google Calendar Events State
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [loadingCalendar, setLoadingCalendar] = useState(false);
  const [syncedCalendarMap, setSyncedCalendarMap] = useState<Record<string, string>>({});

  // Acknowledgment Letter Preview + Confirmation Modal State
  const [previewLetter, setPreviewLetter] = useState<AcknowledgmentLetterContent | null>(null);
  const [previewDeliveryNote, setPreviewDeliveryNote] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingWorkspaceAction>(null);
  const [isExecutingAction, setIsExecutingAction] = useState(false);

  const fetchCalendarEvents = useCallback(async (token: string) => {
    setLoadingCalendar(true);
    try {
      const items = await listUpcomingCalendarEvents(token);
      setCalendarEvents(items);
    } catch (err: any) {
      setActionStatus(`Calendar Sync Notice: ${err?.message || 'Unable to fetch calendar events'}`);
    } finally {
      setLoadingCalendar(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      (user, token) => {
        setGmailUser(user);
        setGmailToken(token);
        fetchCalendarEvents(token);
      },
      () => {
        setGmailUser(null);
        setGmailToken(null);
        setCalendarEvents([]);
      }
    );
    return () => unsubscribe();
  }, [fetchCalendarEvents]);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/leads', {
        credentials: 'include',
      });
      if (!response.ok) {
        if (response.status === 401) {
          setIsAuthenticated(false);
        }
        throw new Error('Unauthorized');
      }
      const data = await response.json();
      setLeads([...(data.leads || [])].reverse());
      setMailHealth(data.mailHealth || null);
      setIsAuthenticated(true);
      setError('');
    } catch {
      setIsAuthenticated(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      try {
        const res = await fetch('/api/admin/status', {
          credentials: 'include',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        setIsConfigured(Boolean(data.configured));
        if (data.authenticated) {
          await fetchLeads();
        }
      } catch {
        // Ignore transient startup failure
      } finally {
        if (active) setCheckingSession(false);
      }
    };
    checkStatus();
    return () => {
      active = false;
    };
  }, [fetchLeads]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.trim().length < 8) {
      setError('Please choose a passcode of at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passcodes do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ passcode: password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Unable to save admin passcode.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setIsConfigured(true);
      await fetchLeads();
    } catch {
      setError('Connection error while configuring passcode.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password.trim()) {
      setError('Please enter your admin passcode.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ passcode: password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Invalid admin passcode');
        setIsAuthenticated(false);
        return;
      }
      setPassword('');
      await fetchLeads();
    } catch {
      setError('Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
    } finally {
      setIsAuthenticated(false);
      setLeads([]);
      setPassword('');
    }
  };

  const handleGoogleConnect = async () => {
    setIsConnecting(true);
    setActionStatus(null);
    try {
      const res = await signInWithGmail();
      if (!res) return;
      setGmailUser(res.user);
      setGmailToken(res.accessToken);
      await fetchCalendarEvents(res.accessToken);
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user' && err?.code !== 'auth/cancelled-popup-request') {
        setActionStatus(`Google Workspace Error: ${err.message || 'Failed to authenticate'}`);
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    await logoutGmail();
    setGmailUser(null);
    setGmailToken(null);
    setCalendarEvents([]);
    setActionStatus(null);
  };

  const buildSampleLetter = (): AcknowledgmentLetterContent =>
    buildAcknowledgmentLetter({
      referenceId: 'RIQ-SAMPLE-01',
      name: 'Bettie Morton',
      email: gmailUser?.email || 'client@company.com',
      phone: '+234 907 593 4287',
      service: 'Digital Platforms & Web Systems (1 hour)',
      details:
        'Enterprise web platform modernization, 99.99% uptime architecture review, and automated customer onboarding workflows.',
      bookingDateLabel: 'Wednesday, December 16, 2026',
      bookingTime: '10:30 AM',
      bookingTimezone: 'Africa/Lagos (WAT)',
      bookingDuration: '1 hour',
    });

  const buildLeadLetter = (lead: Lead): AcknowledgmentLetterContent =>
    buildAcknowledgmentLetter({
      referenceId: `RIQ-${lead.id.slice(0, 8).toUpperCase()}`,
      name: lead.name,
      email: lead.email.includes('@') ? lead.email : 'client@company.com',
      phone: lead.phone,
      service: lead.service,
      details: lead.message,
      submittedAt: lead.date,
      bookingDateLabel: lead.bookingDateLabel,
      bookingTime: lead.bookingTime,
      bookingTimezone: lead.bookingTimezone,
      bookingDuration: lead.bookingDuration,
    });

  const handleOpenSampleLetter = () => {
    setPreviewLetter(buildSampleLetter());
    setPreviewDeliveryNote(
      mailHealth?.lastDiagnostic
        ? `Sample Preview · Note on automatic SMTP mail: ${mailHealth.lastDiagnostic}`
        : 'Sample preview of the automated acknowledgment letter dispatched upon form submission or booking.'
    );
  };

  const handleConfirmWorkspaceAction = async () => {
    if (!pendingAction || !gmailToken) return;
    setIsExecutingAction(true);
    setActionStatus(null);

    try {
      if (pendingAction.kind === 'calendar') {
        const { lead } = pendingAction;
        const windowTimes = buildBookingDateTimeWindow({
          bookingDate: lead.bookingDate,
          bookingTime: lead.bookingTime,
          durationText: lead.bookingDuration || lead.service,
          timeZone: lead.bookingTimezone || 'Africa/Lagos',
        });

        const clientEmail = lead.email.includes('@') && !lead.email.startsWith('WhatsApp/') ? lead.email : undefined;
        const created = await createCalendarBookingEvent(gmailToken, {
          summary: `ReliabilityIQ Consultation: ${lead.service} — ${lead.name}`,
          description: [
            `Client: ${lead.name}`,
            `Contact: ${lead.email}`,
            ...(lead.phone ? [`Phone / WhatsApp: ${lead.phone}`] : []),
            `Service Stream: ${lead.service}`,
            ``,
            `Notes & Requirements:`,
            lead.message,
            ``,
            `Logged via ReliabilityIQ Ventures Admin Hub`,
          ].join('\n'),
          startDateTime: windowTimes.startDateTime,
          endDateTime: windowTimes.endDateTime,
          timeZone: windowTimes.timeZone,
          attendeeEmail: clientEmail,
          attendeeName: lead.name,
        });

        setSyncedCalendarMap((prev) => ({
          ...prev,
          [lead.id]: created?.htmlLink || 'https://calendar.google.com',
        }));
        setActionStatus(`Booking for ${lead.name} added to your Google Calendar.`);
        await fetchCalendarEvents(gmailToken);
      } else if (pendingAction.kind === 'email' || pendingAction.kind === 'sample-email') {
        const { letter } = pendingAction;
        await sendAcknowledgmentLetterViaGmail(gmailToken, letter, letter.recipientEmail);
        setActionStatus(`Acknowledgment letter dispatched via Gmail to ${letter.recipientEmail}.`);
      }
      setPendingAction(null);
    } catch (err: any) {
      setActionStatus(`Workspace Action Error: ${err?.message || 'Request failed'}`);
      setPendingAction(null);
    } finally {
      setIsExecutingAction(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center pt-24 px-6 relative z-20">
        <div className="frosted-panel-elevated rounded-2xl px-6 py-5 flex items-center gap-3 text-sm text-text-secondary">
          <RefreshCw size={18} className="animate-spin text-accent" />
          <span>Verifying session security...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center pt-28 pb-16 px-6 relative z-20">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="frosted-panel-elevated p-8 rounded-[28px] w-full max-w-md relative overflow-hidden"
        >
          <div aria-hidden="true" className="absolute inset-0 glass-reflection" />
          <div className="relative z-10">
            <div className="w-14 h-14 mx-auto mb-5 rounded-2xl bg-accent/15 border border-accent/25 text-accent flex items-center justify-center">
              {isConfigured ? <Lock size={26} /> : <KeyRound size={26} />}
            </div>
            <h2 className="text-2xl font-extrabold text-text-primary text-center mb-2">
              {isConfigured ? 'Admin Access' : 'Create Admin Passcode'}
            </h2>
            <p className="text-text-secondary text-center mb-6 text-sm leading-relaxed">
              {isConfigured
                ? 'Enter your administrative passcode to start a signed, encrypted session.'
                : 'First-run setup: choose an administrative passcode (minimum 8 characters) to claim the dashboard, or set ADMIN_PASSCODE in Settings > Secrets.'}
            </p>

            <form onSubmit={isConfigured ? handleLogin : handleBootstrap} className="space-y-4">
              <div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isConfigured ? 'Enter admin passcode' : 'Create passcode (min 8 characters)'}
                  autoComplete={isConfigured ? 'current-password' : 'new-password'}
                  className="w-full liquid-input rounded-xl px-4 py-3 text-text-primary focus:outline-none focus:border-accent transition-colors"
                  autoFocus
                />
              </div>

              {!isConfigured && (
                <div>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirm admin passcode"
                    autoComplete="new-password"
                    className="w-full liquid-input rounded-xl px-4 py-3 text-text-primary focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
              )}

              {error && <p className="text-red-500 text-xs font-medium text-center">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full crystal-button liquid-hover-sheen !rounded-xl !py-3 font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <RefreshCw size={18} className="animate-spin" />
                ) : isConfigured ? (
                  'Access Dashboard'
                ) : (
                  'Claim & Open Dashboard'
                )}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-border-subtle flex items-center justify-center gap-1.5 text-[11px] font-mono text-text-secondary">
              <ShieldCheck size={13} className="text-accent" />
              <span>Protected with HttpOnly signed session cookies</span>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  const confirmDialogProps = (() => {
    if (!pendingAction) return null;
    if (pendingAction.kind === 'calendar') {
      const { lead } = pendingAction;
      const slotLabel =
        lead.bookingDateLabel && lead.bookingTime
          ? `${lead.bookingDateLabel} · ${lead.bookingTime} (${lead.bookingTimezone || 'Africa/Lagos'})`
          : `Next available slot (${new Date().toLocaleDateString()})`;
      return {
        type: 'calendar' as const,
        title: 'Send Booking to Google Calendar?',
        description: `Create a calendar appointment for ${lead.name} on your connected Google Calendar.`,
        confirmLabel: 'Confirm & Create Event',
        details: [
          { label: 'Event', value: `ReliabilityIQ Consultation: ${lead.service}` },
          { label: 'Client', value: `${lead.name} (${lead.email})` },
          { label: 'Schedule', value: slotLabel },
        ],
      };
    }
    const { letter } = pendingAction;
    return {
      type: 'email' as const,
      title:
        pendingAction.kind === 'sample-email'
          ? 'Send Sample Acknowledgment Letter?'
          : 'Send Acknowledgment Letter via Gmail?',
      description: 'Send the official formatted acknowledgment letter with company signature from your Gmail account.',
      confirmLabel: 'Confirm & Send Email',
      details: [
        { label: 'Recipient', value: `${letter.recipientName} (${letter.recipientEmail})` },
        { label: 'Subject', value: letter.subject },
        { label: 'Reference', value: letter.referenceId },
      ],
    };
  })();

  return (
    <div className="min-h-screen pt-32 pb-24 px-6 md:px-12 relative z-20 bg-transparent">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Google Workspace (Gmail + Google Calendar) Integration Control Center */}
        <div className="p-6 frosted-panel-elevated rounded-2xl relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 glass-reflection" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-accent/15 border border-accent/25 text-accent rounded-xl">
                <Calendar size={24} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-text-primary flex items-center gap-2 flex-wrap">
                  Google Workspace (Gmail &amp; Calendar)
                  {gmailUser ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-xs font-mono font-normal">
                      <CheckCircle2 size={12} /> Connected
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-xs font-mono font-normal">
                      <AlertCircle size={12} /> Disconnected
                    </span>
                  )}
                </h2>
                <p className="text-sm text-text-secondary mt-1 max-w-2xl">
                  {gmailUser
                    ? `Connected as ${gmailUser.email}. Sync client bookings straight to your Google Calendar and dispatch signed acknowledgment letters via Gmail.`
                    : 'Sign in with Google to view your upcoming Calendar schedule, send booking appointments to your Google Calendar, and send acknowledgment letters.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap shrink-0">
              <button
                type="button"
                onClick={handleOpenSampleLetter}
                className="frosted-panel px-4 py-2 rounded-xl text-text-primary hover:border-accent/50 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileText size={14} className="text-accent" />
                <span>Sample Acknowledgment Letter</span>
              </button>

              {gmailUser ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAction({
                        kind: 'sample-email',
                        letter: buildSampleLetter(),
                      })
                    }
                    className="crystal-button !px-4 !py-2 !rounded-xl !text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send size={13} />
                    <span>Send Sample Letter</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleDisconnect}
                    className="frosted-panel px-3.5 py-2 rounded-xl text-text-secondary font-medium text-xs flex items-center gap-1.5 hover:text-red-500 transition-colors cursor-pointer"
                  >
                    <LogOut size={13} /> Disconnect
                  </button>
                </>
              ) : (
                <GoogleSignInButton
                  onClick={handleGoogleConnect}
                  disabled={isConnecting}
                  label={isConnecting ? 'Connecting...' : 'Sign in with Google'}
                />
              )}
            </div>
          </div>

          {/* Live SMTP / Email Diagnostic Notice */}
          {mailHealth && (!mailHealth.smtpConfigured || mailHealth.lastDiagnostic) && (
            <div className="relative z-10 mt-4 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-text-primary flex items-start gap-2.5">
              <AlertCircle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-amber-800 dark:text-amber-300">
                  Automated Server Email Delivery Notice
                </div>
                <p className="text-text-secondary leading-relaxed">
                  {mailHealth.lastDiagnostic ||
                    'Server SMTP credentials (COMPANY_EMAIL_USER / COMPANY_EMAIL_PASS) need a valid Gmail address + 16-character Gmail App Password in Settings > Secrets for unattended background emails. You can still send acknowledgment letters directly below after clicking Sign in with Google.'}
                </p>
              </div>
            </div>
          )}

          {actionStatus && (
            <motion.div
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              className="relative z-10 mt-4 p-3 rounded-xl liquid-input text-xs font-mono text-text-secondary flex items-center justify-between gap-3"
            >
              <span>{actionStatus}</span>
              <button
                type="button"
                onClick={() => setActionStatus(null)}
                className="text-text-secondary hover:text-text-primary cursor-pointer"
              >
                ✕
              </button>
            </motion.div>
          )}
        </div>

        {/* Upcoming Google Calendar Schedule Panel */}
        {gmailUser && gmailToken && (
          <div className="p-6 frosted-panel-elevated rounded-2xl">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-lg font-bold text-text-primary flex items-center gap-2">
                  <Calendar size={18} className="text-accent" />
                  <span>Upcoming Google Calendar Schedule</span>
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Live appointments from your primary Google Calendar ({gmailUser.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => fetchCalendarEvents(gmailToken)}
                disabled={loadingCalendar}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg frosted-panel text-xs font-semibold text-text-primary hover:border-accent/50 cursor-pointer"
              >
                <RefreshCw size={13} className={loadingCalendar ? 'animate-spin' : ''} />
                <span>Refresh Calendar</span>
              </button>
            </div>

            {calendarEvents.length === 0 ? (
              <p className="text-xs text-text-secondary py-3">
                {loadingCalendar
                  ? 'Loading Google Calendar events...'
                  : 'No upcoming events found. Use "Send to My Calendar" on any booking below to schedule it.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {calendarEvents.slice(0, 6).map((evt) => {
                  const startRaw = evt.start?.dateTime || evt.start?.date;
                  const startLabel = startRaw
                    ? new Date(startRaw).toLocaleString('en-US', {
                        dateStyle: 'medium',
                        ...(evt.start?.dateTime ? { timeStyle: 'short' } : {}),
                      })
                    : 'Scheduled';
                  return (
                    <div
                      key={evt.id}
                      className="p-3.5 rounded-xl frosted-panel border border-border-subtle flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-bold text-text-primary line-clamp-1">
                          {evt.summary || 'Untitled Event'}
                        </div>
                        <div className="text-[11px] text-text-secondary mt-1 flex items-center gap-1.5">
                          <Clock size={12} className="text-accent shrink-0" />
                          <span>{startLabel}</span>
                        </div>
                      </div>
                      {evt.htmlLink && (
                        <a
                          href={evt.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-semibold text-accent hover:underline inline-flex items-center gap-1 w-fit"
                        >
                          <span>Open in Calendar</span>
                          <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Lead Activity Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-text-primary mb-2">Lead &amp; Booking Activity</h1>
            <p className="text-text-secondary">
              Overview of all inquiries and consultation bookings across forms and AI chat.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={fetchLeads}
              className="flex items-center gap-2 px-4 py-2.5 frosted-panel rounded-xl hover:border-accent text-text-primary text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              Refresh Data
            </button>
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 px-4 py-2.5 frosted-panel rounded-xl hover:border-red-400/50 text-text-secondary hover:text-red-500 text-sm font-semibold transition-colors cursor-pointer"
            >
              <LogOut size={15} />
              Sign Out
            </button>
          </div>
        </div>

        {/* Leads Table */}
        <div className="frosted-panel-elevated rounded-2xl overflow-hidden">
          {leads.length === 0 ? (
            <div className="p-12 text-center text-text-secondary flex flex-col items-center">
              <Search size={48} className="mb-4 opacity-20" />
              <p className="text-lg font-medium text-text-primary">No leads or bookings captured yet.</p>
              <p className="text-sm mt-1">
                Submit the Services booking scheduler or Contact form to test acknowledgment letter &amp; Calendar sync.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-white/40 dark:bg-white/5 border-b border-border-subtle text-text-secondary text-sm">
                    <th className="px-5 py-4 font-semibold">Date &amp; Slot</th>
                    <th className="px-5 py-4 font-semibold">Contact Details</th>
                    <th className="px-5 py-4 font-semibold">Service &amp; Brief</th>
                    <th className="px-5 py-4 font-semibold">Workspace Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {leads.map((lead) => {
                    const hasEmail = lead.email.includes('@') && !lead.email.startsWith('WhatsApp/');
                    const syncedLink = syncedCalendarMap[lead.id];
                    return (
                      <motion.tr
                        key={lead.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="hover:bg-white/30 dark:hover:bg-white/5 transition-colors"
                      >
                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          <div className="flex items-center gap-2 text-sm text-text-primary font-medium">
                            <Calendar size={14} className="text-text-secondary" />
                            {new Date(lead.date).toLocaleDateString()}
                          </div>
                          <div className="text-xs text-text-secondary ml-6 mt-0.5">
                            {new Date(lead.date).toLocaleTimeString()}
                          </div>
                          {lead.bookingDateLabel && lead.bookingTime && (
                            <div className="mt-2 inline-flex flex-col gap-0.5 px-2.5 py-1.5 rounded-lg bg-accent/10 border border-accent/25 text-[11px] text-accent">
                              <span className="font-bold">
                                Booked: {lead.bookingDateLabel}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Clock size={11} /> {lead.bookingTime}
                              </span>
                              {lead.bookingTimezone && (
                                <span className="inline-flex items-center gap-1 opacity-85">
                                  <Globe size={11} /> {lead.bookingTimezone}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-5 py-4 align-top">
                          <div className="flex items-center gap-2 text-sm font-medium text-text-primary mb-1">
                            <User size={14} className="text-accent" />
                            {lead.name}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-text-secondary">
                            <Mail size={13} />
                            {hasEmail ? (
                              <a href={`mailto:${lead.email}`} className="hover:text-accent transition-colors">
                                {lead.email}
                              </a>
                            ) : (
                              <span>{lead.email}</span>
                            )}
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                lead.acknowledgmentSent
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {lead.acknowledgmentSent ? 'Letter Emailed' : 'Letter Not Auto-Emailed'}
                            </span>
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium mb-2 ${
                              lead.service !== 'N/A'
                                ? 'bg-accent/15 text-accent'
                                : 'bg-white/40 dark:bg-white/10 text-text-secondary border border-border-subtle'
                            }`}
                          >
                            {lead.service}
                          </span>
                          <div className="flex gap-2">
                            <FileText size={14} className="text-text-secondary shrink-0 mt-0.5" />
                            <p className="text-xs text-text-primary line-clamp-3 hover:line-clamp-none transition-all duration-300 max-w-sm whitespace-pre-line">
                              {lead.message || (
                                <span className="text-text-secondary italic">No message provided.</span>
                              )}
                            </p>
                          </div>
                        </td>

                        <td className="px-5 py-4 align-top whitespace-nowrap">
                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewLetter(buildLeadLetter(lead));
                                setPreviewDeliveryNote(
                                  lead.acknowledgmentSent
                                    ? `Acknowledgment letter was dispatched to ${lead.email}.`
                                    : mailHealth?.lastDiagnostic ||
                                        'Preview of the acknowledgment letter with company signature.'
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg frosted-panel hover:border-accent/50 text-xs font-semibold text-text-primary transition-colors cursor-pointer"
                            >
                              <FileText size={12} className="text-accent" />
                              <span>Preview Letter</span>
                            </button>

                            {syncedLink ? (
                              <a
                                href={syncedLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                              >
                                <CheckCircle2 size={12} />
                                <span>In Calendar</span>
                                <ExternalLink size={11} />
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!gmailToken) {
                                    handleGoogleConnect();
                                    return;
                                  }
                                  setPendingAction({ kind: 'calendar', lead });
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/10 hover:bg-accent/20 border border-accent/30 text-xs font-semibold text-accent transition-colors cursor-pointer"
                              >
                                <Calendar size={12} />
                                <span>{gmailToken ? 'Send to My Calendar' : 'Connect Google Calendar'}</span>
                              </button>
                            )}

                            {hasEmail && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!gmailToken) {
                                    handleGoogleConnect();
                                    return;
                                  }
                                  setPendingAction({
                                    kind: 'email',
                                    lead,
                                    letter: buildLeadLetter(lead),
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg frosted-panel hover:border-accent/50 text-xs font-semibold text-text-secondary hover:text-accent transition-colors cursor-pointer"
                              >
                                <Send size={12} />
                                <span>{gmailToken ? 'Send Acknowledgment' : 'Connect Gmail to Send'}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <AcknowledgmentLetterModal
        isOpen={Boolean(previewLetter)}
        onClose={() => setPreviewLetter(null)}
        letter={previewLetter}
        deliveryNote={previewDeliveryNote}
      />

      {confirmDialogProps && (
        <WorkspaceConfirmDialog
          isOpen={Boolean(pendingAction)}
          type={confirmDialogProps.type}
          title={confirmDialogProps.title}
          description={confirmDialogProps.description}
          details={confirmDialogProps.details}
          confirmLabel={confirmDialogProps.confirmLabel}
          isProcessing={isExecutingAction}
          onConfirm={handleConfirmWorkspaceAction}
          onCancel={() => setPendingAction(null)}
        />
      )}
    </div>
  );
};
