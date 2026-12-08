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
} from 'lucide-react';
import { signInWithGmail, sendFormSubmissionViaGmail, logoutGmail, initGmailAuth } from '../lib/gmail';
import { User as FirebaseUser } from 'firebase/auth';

interface Lead {
  id: string;
  name: string;
  email: string;
  service: string;
  message: string;
  date: string;
  deliveredViaGmail?: boolean;
}

export const AdminPanel = () => {
  const [checkingSession, setCheckingSession] = useState(true);
  const [isConfigured, setIsConfigured] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(false);

  // Gmail OAuth State
  const [gmailUser, setGmailUser] = useState<FirebaseUser | null>(null);
  const [gmailToken, setGmailToken] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [testStatus, setTestStatus] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      (user, token) => {
        setGmailUser(user);
        setGmailToken(token);
      },
      () => {
        setGmailUser(null);
        setGmailToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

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

  const handleGmailConnect = async () => {
    setIsConnecting(true);
    setTestStatus(null);
    try {
      const res = await signInWithGmail();
      if (!res) return;
      setGmailUser(res.user);
      setGmailToken(res.accessToken);
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user' && err?.code !== 'auth/cancelled-popup-request') {
        setTestStatus(`Gmail OAuth Error: ${err.message || 'Failed to authenticate'}`);
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleGmailDisconnect = async () => {
    await logoutGmail();
    setGmailUser(null);
    setGmailToken(null);
    setTestStatus(null);
  };

  const handleSendTestEmail = async () => {
    if (!gmailToken) {
      setTestStatus('Please connect Gmail account first.');
      return;
    }
    setTestStatus('Sending test submission via Gmail API...');
    try {
      await sendFormSubmissionViaGmail(
        gmailToken,
        {
          name: 'Admin Test Runner',
          email: gmailUser?.email || 'admin@reliabilityiq.com',
          service: 'Gmail Integration Test',
          details: 'This is a test form submission verified via the ReliabilityIQ Admin Dashboard.',
          subject: '[ReliabilityIQ] Gmail Integration Test Dispatch',
        },
        'info@reliabilityiqventures.com'
      );
      setTestStatus('Success! Test email sent to info@reliabilityiqventures.com via Gmail API.');
    } catch (err: any) {
      setTestStatus(`Failed to send test email: ${err.message}`);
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

  return (
    <div className="min-h-screen pt-32 pb-24 px-6 md:px-12 relative z-20 bg-transparent">
      <div className="max-w-6xl mx-auto">
        {/* Gmail API Integration Control Center */}
        <div className="mb-8 p-6 frosted-panel-elevated rounded-2xl relative overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 glass-reflection" />
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-accent/15 border border-accent/25 text-accent rounded-xl">
                <Mail size={24} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-text-primary flex items-center gap-2 flex-wrap">
                  Gmail Form Submission Integration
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
                <p className="text-sm text-text-secondary mt-1 max-w-xl">
                  {gmailUser
                    ? `Authenticated as ${gmailUser.email}. All website form submissions and leads will be dispatched directly to your Gmail inbox.`
                    : 'Connect your Google/Gmail account to receive website inquiries directly in your inbox via the Gmail API.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap shrink-0">
              {gmailUser ? (
                <>
                  <button
                    onClick={handleSendTestEmail}
                    className="crystal-button !px-4 !py-2.5 !rounded-xl !text-xs flex items-center gap-2 cursor-pointer"
                  >
                    <Send size={14} /> Send Test Dispatch
                  </button>
                  <button
                    onClick={handleGmailDisconnect}
                    className="frosted-panel px-4 py-2.5 rounded-xl text-text-secondary font-medium text-xs flex items-center gap-2 hover:text-red-500 transition-colors cursor-pointer"
                  >
                    <LogOut size={14} /> Disconnect
                  </button>
                </>
              ) : (
                <button
                  onClick={handleGmailConnect}
                  disabled={isConnecting}
                  className="crystal-button !px-5 !py-2.5 !rounded-xl !text-xs flex items-center gap-2.5 cursor-pointer"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#ffffff"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#ffffff"
                      opacity="0.8"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                  </svg>
                  <span>{isConnecting ? 'Authenticating...' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>
          </div>

          {testStatus && (
            <motion.div
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              className="relative z-10 mt-4 p-3 rounded-xl liquid-input text-xs font-mono text-text-secondary flex items-center justify-between"
            >
              <span>{testStatus}</span>
              <button onClick={() => setTestStatus(null)} className="text-text-secondary hover:text-text-primary cursor-pointer">
                ✕
              </button>
            </motion.div>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-text-primary mb-2">Lead Activity</h1>
            <p className="text-text-secondary">Overview of all inquiries captured across forms and AI consultations.</p>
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

        <div className="frosted-panel-elevated rounded-2xl overflow-hidden">
          {leads.length === 0 ? (
            <div className="p-12 text-center text-text-secondary flex flex-col items-center">
              <Search size={48} className="mb-4 opacity-20" />
              <p className="text-lg font-medium text-text-primary">No leads captured yet.</p>
              <p>Use the consultation form or AI Advisor in the bottom right to test lead capture.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-white/40 dark:bg-white/5 border-b border-border-subtle text-text-secondary text-sm">
                    <th className="px-6 py-4 font-semibold">Date</th>
                    <th className="px-6 py-4 font-semibold">Contact Details</th>
                    <th className="px-6 py-4 font-semibold">Service Interest</th>
                    <th className="px-6 py-4 font-semibold">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {leads.map((lead) => (
                    <motion.tr
                      key={lead.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="hover:bg-white/30 dark:hover:bg-white/5 transition-colors"
                    >
                      <td className="px-6 py-4 align-top whitespace-nowrap">
                        <div className="flex items-center gap-2 text-sm text-text-primary">
                          <Calendar size={14} className="text-text-secondary" />
                          {new Date(lead.date).toLocaleDateString()}
                        </div>
                        <div className="text-xs text-text-secondary ml-6 mt-1">
                          {new Date(lead.date).toLocaleTimeString()}
                        </div>
                      </td>
                      <td className="px-6 py-4 align-top">
                        <div className="flex items-center gap-2 text-sm font-medium text-text-primary mb-1">
                          <User size={14} className="text-accent" />
                          {lead.name}
                        </div>
                        <div className="flex items-center gap-2 text-sm text-text-secondary">
                          <Mail size={14} />
                          {lead.email.includes('@') && !lead.email.startsWith('WhatsApp/') ? (
                            <a href={`mailto:${lead.email}`} className="hover:text-accent transition-colors">
                              {lead.email}
                            </a>
                          ) : (
                            <span>{lead.email}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 align-top">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            lead.service !== 'N/A'
                              ? 'bg-accent/15 text-accent'
                              : 'bg-white/40 dark:bg-white/10 text-text-secondary border border-border-subtle'
                          }`}
                        >
                          {lead.service}
                        </span>
                      </td>
                      <td className="px-6 py-4 align-top">
                        <div className="flex gap-2">
                          <FileText size={14} className="text-text-secondary shrink-0 mt-0.5" />
                          <p className="text-sm text-text-primary line-clamp-3 hover:line-clamp-none transition-all duration-300 max-w-md whitespace-pre-line">
                            {lead.message || <span className="text-text-secondary italic">No message provided.</span>}
                          </p>
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
