import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { SessionUser } from '../shared/contracts';
import { api, ApiError } from './api';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  error: string;
  retry: () => void;
  setUser: (user: SessionUser | null) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.currentUser(controller.signal).then(
      ({ user }) => { if (!controller.signal.aborted) setUser(user); },
      (error: unknown) => {
        if (!controller.signal.aborted && !(error instanceof ApiError && error.status === 401)) {
          setError(error instanceof Error ? error.message : 'Could not load your session.');
        }
      },
    ).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    const expire = () => setUser(null);
    window.addEventListener('lighttale-session-expired', expire);
    return () => window.removeEventListener('lighttale-session-expired', expire);
  }, []);

  function retry() {
    setError('');
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  return <AuthContext.Provider value={{ user, loading, error, retry, setUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider is missing');
  return auth;
}
