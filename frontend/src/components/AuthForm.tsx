import { useState, type FormEvent } from 'react';

interface AuthFormProps {
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name: string) => Promise<void>;
}

/**
 * Single component handling both login and registration, toggled by a mode flag -- they
 * share every field and nearly all logic, so one form beats two near-duplicate ones.
 * Styling now lives in index.css (see the additions appended there) rather than an inline
 * <style> block -- this project keeps all styling in one centralized stylesheet with
 * BEM-ish classes (.shorten-form, .ticket, etc.), and .form-error specifically is REUSED
 * from ShortenForm's existing error styling rather than redefined here.
 */
export function AuthForm({ login, register }: AuthFormProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(email, password, name);
      }
    } catch (err) {
      // ApiRequestError (thrown by authClient.ts, same shape client.ts already uses) has
      // a real message from the backend's ApiError contract -- real user-facing copy,
      // same principle already applied to ShortenForm.tsx's error handling.
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="auth-form">
      <h2 className="auth-form-title">{mode === 'login' ? 'Sign in' : 'Create an account'}</h2>

      {mode === 'register' && (
        <label className="auth-form-field">
          Name
          <input
            className="auth-form-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
      )}
      <label className="auth-form-field">
        Email
        <input
          className="auth-form-input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </label>

      <label className="auth-form-field">
        Password
        <input
          className="auth-form-input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={8}
          required
        />
      </label>

      {error && <div className="form-error">{error}</div>}

      <button type="submit" className="auth-form-submit" disabled={submitting}>
        {submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
      </button>

      <button
        type="button"
        className="auth-form-toggle"
        onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
      >
        {mode === 'login' ? 'Need an account? Register' : 'Already have an account? Sign in'}
      </button>
    </form>
  );
}
