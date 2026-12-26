import { useEffect, useState } from 'react';
import { AuthContext } from './useAuth';
import { STORAGE_KEYS } from '../utils/constants';
import { getProfile, logoutUser } from '../services/authService';
import { closeRealtime } from '../services/realtime';

function restoreSession() {
  try {
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
    const user = JSON.parse(localStorage.getItem(STORAGE_KEYS.USER) || 'null');
    return token && user ? { token, user } : { token: null, user: null };
  } catch {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
    return { token: null, user: null };
  }
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(restoreSession);
  const { user, token } = session;
  const loading = false;

  // Re-read the profile once per load so role and doctor/patient links stay current.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getProfile()
      .then((profile) => {
        if (cancelled) return;
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(profile));
        setSession((current) => (current.token === token ? { ...current, user: profile } : current));
      })
      .catch(() => { /* A 401 is handled globally by the API client. */ });
    return () => { cancelled = true; };
  }, [token]);

  const login = (userData, authToken) => {
    closeRealtime();
    setSession({ user: userData, token: authToken });
    localStorage.setItem(STORAGE_KEYS.TOKEN, authToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
  };

  const logout = () => {
    logoutUser().catch(() => {});
    closeRealtime();
    setSession({ user: null, token: null });
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};
