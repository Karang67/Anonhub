/**
 * @file AdminLogin.jsx
 * @description Admin login page styled with Tailwind CSS v4.
 */

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { getApiUrl } from '../config';

export default function AdminLogin() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch(getApiUrl('/api/admin/login'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const contentType = res.headers.get('content-type') || '';
      let data;
      if (contentType.includes('application/json')) {
        data = await res.json();
      } else {
        const text = await res.text();
        throw new Error(text || 'Authentication failed.');
      }
      if (!res.ok) throw new Error(data.error || 'Authentication failed.');
      navigate('/admin/feedback');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[76dvh] w-full max-w-[900px] items-center justify-center px-4 py-10">
      <div className="w-full max-w-[480px] rounded-[22px] border border-border bg-surface p-7 shadow-xl sm:p-8">
        <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Shield size={22} />
        </div>
        <h2 className="m-0 mb-2 text-2xl font-bold text-foreground">Admin Login</h2>
        <p className="m-0 mb-6 text-sm text-muted">Enter your admin credentials to access feedback and RBAC settings.</p>

        <form className="grid gap-4" onSubmit={handleSubmit}>
          <label className="grid gap-2 text-sm font-semibold text-foreground">
            Username
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Admin username"
              autoComplete="username"
              required
              className="w-full rounded-xl border border-border bg-canvas px-4 py-3 text-base text-foreground outline-none transition focus:border-primary"
            />
          </label>

          <label className="grid gap-2 text-sm font-semibold text-foreground">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete="current-password"
              required
              className="w-full rounded-xl border border-border bg-canvas px-4 py-3 text-base text-foreground outline-none transition focus:border-primary"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-3 text-sm font-medium text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-1 w-full cursor-pointer rounded-xl border-none bg-primary px-4 py-3.5 text-base font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </main>
  );
}
