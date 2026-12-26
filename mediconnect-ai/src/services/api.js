import axios from 'axios';
import { STORAGE_KEYS } from '../utils/constants';

/**
 * Base Axios instance — all API calls go through here.
 *
 * Set your backend URL in .env:
 *   VITE_API_BASE_URL=http://localhost:8000/api
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// ─── Request Interceptor ──────────────────────────────────────────────────────
// Automatically attaches Bearer token to every request
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// ─── Response Interceptor ─────────────────────────────────────────────────────
// Handles global errors (401 → logout, network errors, etc.)
api.interceptors.response.use(
  (response) => response.data,          // unwrap response.data automatically
  (error) => {
    const status = error.response?.status;

    // A wrong password must show its error, not reload the sign-in page.
    const isSignIn = /\/auth\/login|\/portal\/register/.test(error.config?.url || '');
    if (status === 401 && !isSignIn) {
      // Token expired or revoked — clear session and return to sign-in.
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
      localStorage.removeItem(STORAGE_KEYS.USER);
      if (window.location.pathname !== '/login') window.location.href = '/login';
    }

    // Build a clean error object for the calling code
    let message =
      error.response?.data?.message ||
      error.response?.data?.detail ||
      error.message ||
      'An unexpected error occurred.';
    if (!error.response && error.code === 'ERR_NETWORK') {
      message = 'Cannot reach the backend. Start the project and refresh this page.';
    }
    if (Array.isArray(message)) message = message.map(item => item.msg || 'Invalid field').join('; ');

    return Promise.reject({ status, message, raw: error });
  }
);

export default api;
