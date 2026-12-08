import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { AcknowledgmentLetterContent } from './acknowledgmentLetter';

// Initialize Firebase App safely
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);

// Combined Gmail + Google Calendar Workspace scopes
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.acls',
  'https://www.googleapis.com/auth/calendar.acls.readonly',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/calendar.calendars.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.events.owned.readonly',
  'https://www.googleapis.com/auth/calendar.events.public.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.settings.readonly',
] as const;

const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}

// In-memory token cache (Do NOT put in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface FormSubmissionPayload {
  name: string;
  email: string;
  service?: string;
  details?: string;
  subject?: string;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  htmlLink?: string;
  status?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: Array<{ email: string; displayName?: string; responseStatus?: string }>;
}

export interface CreateCalendarBookingInput {
  summary: string;
  description: string;
  startDateTime: string;
  endDateTime: string;
  timeZone: string;
  attendeeEmail?: string;
  attendeeName?: string;
}

/**
 * Listen to auth state changes and manage cached token
 */
export const initGmailAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
    } else {
      if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    }
  });
};

/**
 * Sign in with Google Popup to obtain Google Workspace (Gmail + Calendar) Access Token
 */
export const signInWithGmail = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);

    if (!credential?.accessToken) {
      throw new Error('Failed to retrieve access token from Google Sign-In.');
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: any) {
    if (
      error?.code === 'auth/popup-closed-by-user' ||
      error?.code === 'auth/cancelled-popup-request' ||
      error?.message?.includes('popup-closed-by-user')
    ) {
      return null;
    }
    console.warn('Google OAuth Sign-in notice:', error?.message || error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getGmailAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const setGmailAccessToken = (token: string | null) => {
  cachedAccessToken = token;
};

export const logoutGmail = async () => {
  await signOut(auth);
  cachedAccessToken = null;
};

function throwNormalizedWorkspaceError(status: number, rawMessage?: string, fallback?: string): never {
  const lower = (rawMessage || '').toLowerCase();
  if (
    status === 401 ||
    (status === 403 && (lower.includes('insufficient') || lower.includes('scope') || lower.includes('permission')))
  ) {
    cachedAccessToken = null;
    throw new Error(
      'Google Workspace session expired or needs updated Gmail/Calendar permissions. Please click Sign in with Google again.'
    );
  }
  throw new Error(rawMessage || fallback || 'Google Workspace request failed.');
}

const encodeBase64UrlUtf8 = (raw: string): string => {
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/**
 * Send an email directly via the Gmail REST API (users.me.messages.send)
 */
export const sendFormSubmissionViaGmail = async (
  accessToken: string,
  submission: FormSubmissionPayload,
  recipientEmail?: string
) => {
  const sanitizeMimeHeader = (val: string) => val.replace(/[\r\n\0]+/g, ' ').trim();
  const targetRecipient = sanitizeMimeHeader(recipientEmail || 'info@reliabilityiqventures.com');
  const emailSubject = sanitizeMimeHeader(
    submission.subject || `[ReliabilityIQ] New Form Submission: ${submission.service || 'General Inquiry'}`
  );

  const bodyText = [
    `NEW FORM SUBMISSION RECEIVED`,
    `----------------------------------------`,
    `Name: ${submission.name}`,
    `Sender Email: ${submission.email}`,
    `Service Stream: ${submission.service || 'N/A'}`,
    `Submitted At: ${new Date().toLocaleString()}`,
    ``,
    `DETAILS / TRANSMISSION PACKET:`,
    `${submission.details || 'No additional details provided.'}`,
    ``,
    `----------------------------------------`,
    `Transmitted via ReliabilityIQ Ventures Gmail Integration.`,
  ].join('\r\n');

  const rawEmailString = [
    `To: ${targetRecipient}`,
    `Subject: ${emailSubject}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 7bit`,
    ``,
    bodyText,
  ].join('\r\n');

  const response = await fetch('https://gmail.googleapis.com/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: encodeBase64UrlUtf8(rawEmailString),
    }),
  });

  if (!response.ok) {
    const errorJson = await response.json().catch(() => ({}));
    throwNormalizedWorkspaceError(response.status, errorJson.error?.message, 'Failed to dispatch email via Gmail API');
  }

  return await response.json();
};

/**
 * Dispatch a formatted HTML + plain-text Acknowledgment Letter via Gmail REST API
 */
export const sendAcknowledgmentLetterViaGmail = async (
  accessToken: string,
  letter: AcknowledgmentLetterContent,
  recipientOverride?: string
) => {
  const sanitizeMimeHeader = (val: string) => val.replace(/[\r\n\0]+/g, ' ').trim();
  const targetRecipient = sanitizeMimeHeader(recipientOverride || letter.recipientEmail);
  const boundary = `riq_ack_${Date.now().toString(36)}`;

  const mimeEmail = [
    `To: ${targetRecipient}`,
    `Reply-To: info@reliabilityiqventures.com`,
    `Subject: ${sanitizeMimeHeader(letter.subject)}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    letter.plainText,
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    letter.html,
    ``,
    `--${boundary}--`,
  ].join('\r\n');

  const response = await fetch('https://gmail.googleapis.com/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: encodeBase64UrlUtf8(mimeEmail),
    }),
  });

  if (!response.ok) {
    const errorJson = await response.json().catch(() => ({}));
    throwNormalizedWorkspaceError(
      response.status,
      errorJson.error?.message,
      'Failed to send acknowledgment letter via Gmail API'
    );
  }

  return await response.json();
};

/**
 * List upcoming events from user's Google Calendar via backend proxy
 */
export const listUpcomingCalendarEvents = async (
  accessToken: string
): Promise<CalendarEventItem[]> => {
  const response = await fetch('/api/calendar/events', {
    method: 'GET',
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throwNormalizedWorkspaceError(response.status, data?.error, 'Unable to load Google Calendar events');
  }

  return Array.isArray(data.events) ? data.events : [];
};

/**
 * Create a booking event on the authenticated user's Google Calendar via backend proxy
 */
export const createCalendarBookingEvent = async (
  accessToken: string,
  payload: CreateCalendarBookingInput
): Promise<CalendarEventItem> => {
  const response = await fetch('/api/calendar/events', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throwNormalizedWorkspaceError(response.status, data?.error, 'Failed to add booking to Google Calendar');
  }

  return data.event;
};

/**
 * Convert selected date (YYYY-MM-DD), time ("10:30 AM"), and duration ("45 minutes" / "1 hour")
 * into local RFC3339-compatible dateTime strings with the chosen IANA timezone.
 */
export function buildBookingDateTimeWindow({
  bookingDate,
  bookingTime,
  durationText,
  timeZone,
}: {
  bookingDate?: string;
  bookingTime?: string;
  durationText?: string;
  timeZone?: string;
}): { startDateTime: string; endDateTime: string; timeZone: string } {
  const now = new Date();
  const fallbackDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const datePart = bookingDate && /^\d{4}-\d{2}-\d{2}$/.test(bookingDate) ? bookingDate : fallbackDate;

  let hour24 = 10;
  let minute = 0;
  const timeMatch = (bookingTime || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (timeMatch) {
    hour24 = parseInt(timeMatch[1], 10);
    minute = parseInt(timeMatch[2], 10);
    const period = (timeMatch[3] || '').toUpperCase();
    if (period === 'PM' && hour24 < 12) hour24 += 12;
    if (period === 'AM' && hour24 === 12) hour24 = 0;
  }

  let durationMinutes = 60;
  if (durationText) {
    const minMatch = durationText.match(/(\d+)\s*min/i);
    const hrMatch = durationText.match(/(\d+)\s*h/i);
    if (minMatch) durationMinutes = parseInt(minMatch[1], 10);
    else if (hrMatch) durationMinutes = parseInt(hrMatch[1], 10) * 60;
  }

  const [y, m, d] = datePart.split('-').map((n) => parseInt(n, 10));
  const resolvedTz = timeZone || 'Africa/Lagos';

  let startUtcMs = Date.UTC(y, m - 1, d, hour24, minute, 0);
  try {
    const guess = new Date(startUtcMs);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(guess);

    const getNum = (type: string) => {
      const val = parseInt(parts.find((p) => p.type === type)?.value || '0', 10);
      return Number.isNaN(val) ? 0 : val;
    };
    const tzYear = getNum('year');
    const tzMonth = getNum('month');
    const tzDay = getNum('day');
    const tzHour = getNum('hour') % 24;
    const tzMin = getNum('minute');
    const tzAsUtcMs = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMin, 0);
    const offsetMs = tzAsUtcMs - startUtcMs;
    startUtcMs = startUtcMs - offsetMs;
  } catch {
    // Fallback to browser local offset if IANA timezone string is unsupported
    startUtcMs = new Date(y, m - 1, d, hour24, minute, 0).getTime();
  }

  const startDate = new Date(startUtcMs);
  const endDate = new Date(startUtcMs + durationMinutes * 60 * 1000);

  return {
    startDateTime: startDate.toISOString(),
    endDateTime: endDate.toISOString(),
    timeZone: resolvedTz,
  };
}
