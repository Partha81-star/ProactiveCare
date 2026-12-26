// Appointment times come from the API as hospital wall-clock ISO strings
// without an offset (e.g. "2026-12-28T10:30:00"), so they are parsed and
// shown as local times.

/** YYYY-MM-DD for a Date in the browser's local calendar (not UTC). */
export const localDateString = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export const addDays = (date, days) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

export const formatTime = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export const formatDate = (iso, options = { weekday: 'short', day: 'numeric', month: 'short' }) => {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString([], options);
};

export const formatDateTime = (iso) => `${formatDate(iso)} · ${formatTime(iso)}`;

export const timeAgo = (timestamp, now) => {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
};

export const initialsOf = (name = '') =>
  name.replace(/^(dr|mr|mrs|ms|nurse)\.?\s+/i, '').split(/\s+/).filter(Boolean)
    .map((part) => part[0]).join('').slice(0, 2).toUpperCase() || '—';

export const STATUS_STYLE = {
  Scheduled:   'bg-blue-50 text-blue-700 border-blue-200',
  Confirmed:   'bg-green-50 text-green-700 border-green-200',
  Rescheduled: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Pending:     'bg-amber-50 text-amber-700 border-amber-200',
  Cancelled:   'bg-red-50 text-red-700 border-red-200',
  Completed:   'bg-slate-100 text-slate-600 border-slate-200',
};

export const ACTIVE_STATUSES = ['Scheduled', 'Confirmed', 'Rescheduled', 'Pending'];

/** Idempotency key for one booking attempt (randomUUID needs HTTPS or localhost). */
export const newRequestKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

/** 'HH:MM' → '10:30 AM' */
export const slotLabel = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
