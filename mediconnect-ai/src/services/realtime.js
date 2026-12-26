import { STORAGE_KEYS } from '../utils/constants';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
// Production builds without VITE_VOICE_BASE_URL hide the browser receptionist.
export const VOICE_BASE_URL = import.meta.env.VITE_VOICE_BASE_URL ?? (import.meta.env.DEV ? 'http://localhost:8001' : '');
export const VOICE_ENABLED = Boolean(VOICE_BASE_URL);

/*
 * One authenticated WebSocket per browser tab, shared by every subscriber.
 * The server pushes typed events (appointment.created/updated/deleted,
 * doctor.updated, patient.created, slots.changed). Subscribers also get
 * synthetic {type: 'connection', online} events for a live indicator.
 */
const listeners = new Set();
let socket = null;
let reconnectTimer = null;
let pingTimer = null;
let attempts = 0;
let connectedBefore = false;

const emit = (event) => listeners.forEach((listener) => {
  try { listener(event); } catch { /* One broken listener must not stop the others. */ }
});

function socketUrl() {
  const url = new URL(API_BASE_URL, window.location.origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws/events';
  url.search = '';
  return url;
}

function scheduleReconnect() {
  if (!listeners.size || reconnectTimer) return;
  const delay = Math.min(30000, 1000 * 2 ** attempts++);
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, delay);
}

function connect() {
  const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
  if (!token || !listeners.size || socket) return;
  const ws = new WebSocket(socketUrl());
  socket = ws;
  ws.onopen = () => {
    ws.send(JSON.stringify({ token }));
    pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), 25000);
  };
  ws.onmessage = (message) => {
    let event;
    try { event = JSON.parse(message.data); } catch { return; }
    if (event.type === 'ready') {
      attempts = 0;
      emit({ type: 'connection', online: true });
      emit({ ...event, reconnect: connectedBefore });
      connectedBefore = true;
      return;
    }
    emit(event);
  };
  ws.onclose = () => {
    clearInterval(pingTimer);
    if (socket === ws) socket = null;
    emit({ type: 'connection', online: false });
    scheduleReconnect();
  };
  ws.onerror = () => ws.close();
}

/** Subscribe to every live event. Returns an unsubscribe function. */
export function subscribeEvents(handler) {
  listeners.add(handler);
  if (socket?.readyState === WebSocket.OPEN) handler({ type: 'connection', online: true });
  connect();
  return () => {
    listeners.delete(handler);
    if (!listeners.size) closeRealtime();
  };
}

/** Close the shared socket, e.g. on logout so the next login reconnects with its own token. */
export function closeRealtime() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  attempts = 0;
  connectedBefore = false;
  const ws = socket;
  socket = null;
  ws?.close();
}

const DATA_EVENTS = /^(appointment\.|doctor\.|patient\.|slots\.)/;

/**
 * Call `refresh` whenever appointment-related data changes anywhere, after a
 * reconnect, and every 30 s as a safety net. Returns an unsubscribe function.
 */
export function subscribeAppointments(refresh) {
  const off = subscribeEvents((event) => {
    if (DATA_EVENTS.test(event.type) || (event.type === 'ready' && event.reconnect)) refresh(event);
  });
  const poll = setInterval(() => refresh({ type: 'poll' }), 30000);
  return () => { off(); clearInterval(poll); };
}
