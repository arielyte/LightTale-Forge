import { useEffect, useState, type FormEvent } from 'react';
import { AccountSpread, LibraryMark } from './LibraryChart';
import { ArrowRight, LogOut, PanelsTopLeft } from 'lucide-react';
import { Link, Navigate, Outlet, useMatch } from 'react-router';
import { emailPattern, limits } from '../shared/contracts';
import { api } from './api';
import { AuthProvider, useAuth } from './AuthContext';
import { preferences } from './preferences';
import './workspace.css';

export function Workspace() {
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.loadTheme();
  }, []);
  return <AuthProvider><WorkspaceLayout /></AuthProvider>;
}

function WorkspaceLayout() {
  const boardRoute = useMatch('/projects/:projectId/workspace');
  const { user, loading, error, retry, setUser } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  async function logout() {
    setLogoutError('');
    setLoggingOut(true);
    try {
      await api.logout();
      setUser(null);
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Could not sign out.');
    } finally {
      setLoggingOut(false);
    }
  }

  if (boardRoute && !loading && !error) return <Outlet />;

  return <div className="account-workspace library">
    <header className="workspace-bar">
      <Link className="workspace-brand" to="/projects"><LibraryMark />LightTale Forge</Link>
      <nav aria-label="Workspace">
        <Link to="/demo"><PanelsTopLeft size={17} aria-hidden />Board demo</Link>
        {user && <button className="workspace-secondary" disabled={loggingOut} onClick={() => void logout()}>
          <LogOut size={17} aria-hidden />
          {loggingOut ? 'Signing out…' : 'Sign out'}
        </button>}
      </nav>
    </header>
    <main className="workspace-content">
      {logoutError && <p role="alert">{logoutError}</p>}
      {loading ? <p role="status">Checking your session…</p> : error ? <>
        <p role="alert">{error}</p>
        <button type="button" className="workspace-secondary" onClick={retry}>Try again</button>
      </> : <Outlet />}
    </main>
  </div>;
}

export function RequireSession() {
  return useAuth().user ? <Outlet /> : <Navigate to="/login" replace />;
}

export function AuthPage({ register = false }: { register?: boolean }) {
  const { user, setUser } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (user) return <Navigate to="/projects" replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!emailPattern.test(email.trim()) || email.trim().length > limits.email) {
      setError('Enter a valid email address.');
      return;
    }
    if (new TextEncoder().encode(password).length > limits.passwordBytes ||
        (register && (password.length < limits.passwordMin || !displayName.trim()))) {
      setError(register ? 'Enter a display name and a password of at least 12 characters and at most 72 UTF-8 bytes.'
        : 'Enter a password of at most 72 UTF-8 bytes.');
      return;
    }
    setSubmitting(true);
    try {
      const result = register ? await api.register({ email, password, displayName }) : await api.login({ email, password });
      setUser(result.user);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  return <AccountSpread>
    <div className="workspace-auth">
      <h1>{register ? 'Create an account' : 'Sign in'}</h1>
      <form className="workspace-form" onSubmit={submit}>
        {register && <label>Display name<input value={displayName} onChange={(event) => setDisplayName(event.target.value)}
          required maxLength={limits.displayName} autoComplete="nickname" /></label>}
        <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)}
          required maxLength={limits.email} autoComplete="username" /></label>
        <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)}
          required minLength={register ? limits.passwordMin : undefined} maxLength={limits.passwordBytes}
          autoComplete={register ? 'new-password' : 'current-password'}
          aria-describedby={register ? 'password-guide' : undefined} /></label>
        {register && <p id="password-guide">Use at least 12 characters.</p>}
        {error && <p role="alert">{error}</p>}
        <button className="library-primary" aria-busy={submitting} disabled={submitting}>
          {submitting ? (register ? 'Creating account…' : 'Signing in…') : (register ? 'Create account' : 'Sign in')}
          <ArrowRight size={18} aria-hidden />
        </button>
      </form>
      <p>{register ? 'Already have an account? ' : 'New to LightTale Forge? '}
        <Link to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create an account'}</Link>
      </p>
    </div>
  </AccountSpread>;
}
