/**
 * @file AdminFeedback.jsx
 * @description Admin feedback dashboard styled with Tailwind CSS v4.
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sliders } from 'lucide-react';
import { getApiUrl } from '../config';

export default function AdminFeedback() {
  const navigate = useNavigate();
  const [feedback, setFeedback] = useState([]);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadAdminData() {
      setLoading(true);
      setError('');
      try {
        const [feedbackRes, statusRes] = await Promise.all([
          fetch(getApiUrl('/api/admin/feedback'), { credentials: 'include' }),
          fetch(getApiUrl('/api/admin/feedback/status'), { credentials: 'include' })
        ]);

        if (feedbackRes.status === 401 || feedbackRes.status === 403 || statusRes.status === 401 || statusRes.status === 403) {
          navigate('/admin/login');
          return;
        }

        const feedbackData = await feedbackRes.json();
        if (!feedbackRes.ok) throw new Error(feedbackData.error || 'Failed to load feedback.');

        const statusData = await statusRes.json();
        if (!statusRes.ok) throw new Error(statusData.error || 'Failed to load status.');

        setFeedback(feedbackData);
        setStatus(statusData);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadAdminData();
  }, [navigate]);

  return (
    <main className="mx-auto flex w-full max-w-[1060px] flex-1 flex-col gap-4 px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-2xl font-bold text-foreground">Admin Feedback</h2>
          <p className="m-0 mt-1 text-sm text-muted">Submitted feedback from the Help page.</p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/admin/features')}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
        >
          <Sliders size={15} />
          <span>Manage Features &amp; RBAC</span>
        </button>
      </div>

      {status && (
        <div
          className={`inline-block w-fit rounded-xl border px-4 py-2.5 text-sm font-medium ${
            status.emailDeliveryEnabled
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400'
          }`}
        >
          {status.message}
        </div>
      )}

      {loading && <div className="rounded-xl border border-border bg-surface p-5 text-sm text-muted">Loading feedback...</div>}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm font-medium text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {!loading && !error && (
        <div className="w-full overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-canvas/80 text-xs font-semibold tracking-wider text-muted uppercase">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Rating</th>
                <th className="px-4 py-3">Message</th>
              </tr>
            </thead>
            <tbody>
              {feedback.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted">
                    No feedback entries yet.
                  </td>
                </tr>
              ) : (
                feedback.map((item) => (
                  <tr key={item.id} className="border-b border-border last:border-b-0 hover:bg-canvas/50">
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{new Date(item.createdAt).toLocaleString()}</td>
                    <td className="px-4 py-3 font-medium text-foreground">{item.name}</td>
                    <td className="px-4 py-3 text-muted">{item.email}</td>
                    <td className="px-4 py-3 text-foreground">{item.rating || '-'}</td>
                    <td className="px-4 py-3 text-foreground">{item.message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
