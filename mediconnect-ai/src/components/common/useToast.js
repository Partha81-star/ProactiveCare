import { useCallback, useEffect, useRef, useState } from 'react';

/** const [toast, showToast] = useToast(); ... <Toast toast={toast} /> */
export function useToast(duration = 4000) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((type, message) => {
    clearTimeout(timer.current);
    setToast({ type, message });
    timer.current = setTimeout(() => setToast(null), duration);
  }, [duration]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [toast, show];
}
