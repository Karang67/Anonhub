import React, { useState } from 'react';
import { getApiUrl } from '../config';

export default function FeedbackForm({ onSuccess }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const resetForm = () => {
    setMessage('');
    setName('');
    setEmail('');
    setRating(5);
    setError('');
    setSuccess(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanMessage = message.trim();
    if (!cleanMessage) {
      setError('Please enter your feedback message.');
      return;
    }

    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address or leave it blank.');
      return;
    }

    const cleanName = name.trim();

    setLoading(true);
    let web3Sent = false;
    let dbSent = false;

    // 1. Send via Web3Forms (if configured in environment)
    const WEB3FORMS_KEY = import.meta.env.VITE_WEB3FORMS_ACCESS_KEY || '';
    let web3ErrorMsg = '';

    if (WEB3FORMS_KEY) {
      try {
        const formData = new FormData();
        formData.append('access_key', WEB3FORMS_KEY);
        formData.append('name', cleanName || 'Anonymous User');
        formData.append('email', cleanEmail || 'no-reply@anonhub.app');
        formData.append('subject', `New AnonHub Feedback (${rating} Stars)`);
        formData.append('rating', `${rating} / 5`);
        formData.append('message', cleanMessage);

        const wRes = await fetch('https://api.web3forms.com/submit', {
          method: 'POST',
          body: formData
        });

        const wData = await wRes.json().catch(() => null);
        if (wRes.ok && wData?.success) {
          web3Sent = true;
        } else if (wData?.message) {
          web3ErrorMsg = wData.message;
          console.warn('Web3Forms message:', wData.message);
        }
      } catch (wErr) {
        console.warn('Web3Forms dispatch error:', wErr);
      }
    }

    // 2. Save to local database if backend API is reachable
    try {
      const payload = {
        message: cleanMessage,
        rating: Number(rating) || 5
      };
      if (cleanName) payload.name = cleanName;
      if (cleanEmail) payload.email = cleanEmail;

      const res = await fetch(getApiUrl('/api/feedback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        dbSent = true;
      }
    } catch (apiErr) {
      console.warn('Backend API save warning:', apiErr);
    }

    // If either Web3Forms or database save succeeded, consider submission successful
    if (web3Sent || dbSent) {
      setSuccess(true);
      if (onSuccess) onSuccess();
    } else {
      setError(web3ErrorMsg || 'Submission failed. Please check your network connection and try again.');
    }
    setLoading(false);
  };

  if (success) {
    return (
      <div className="rounded-lg border border-emerald-600/30 bg-emerald-600/12 p-3 font-bold text-emerald-700">
        <p className="m-0 mb-3">Thank you — your feedback has been submitted successfully!</p>
        <button
          className="cursor-pointer rounded-lg border-none bg-[linear-gradient(135deg,var(--primary-color),var(--secondary-color))] px-3.5 py-1.5 text-[0.88rem] font-bold text-white"
          type="button"
          onClick={resetForm}
        >
          Send Another Feedback
        </button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2.5 rounded-[10px] border-[1.5px] border-border bg-surface px-2.5 py-3 shadow-sm sm:p-3.5"
      onSubmit={submit}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className="flex-1 rounded-lg border border-border bg-canvas px-3 py-2.5 text-base text-foreground outline-none focus:border-primary sm:text-sm"
          placeholder="Your name (optional)"
          value={name}
          onChange={e => setName(e.target.value)}
        />
        <input
          className="flex-1 rounded-lg border border-border bg-canvas px-3 py-2.5 text-base text-foreground outline-none focus:border-primary sm:text-sm"
          placeholder="Email (optional)"
          value={email}
          onChange={e => setEmail(e.target.value)}
          type="email"
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="font-semibold text-muted">Rating</label>
        <select
          className="rounded-lg border border-border bg-canvas px-2.5 py-2 text-base text-foreground outline-none focus:border-primary sm:text-sm"
          value={rating}
          onChange={e => setRating(Number(e.target.value))}
        >
          <option value={5}>5 - Excellent</option>
          <option value={4}>4 - Good</option>
          <option value={3}>3 - Okay</option>
          <option value={2}>2 - Poor</option>
          <option value={1}>1 - Terrible</option>
        </select>
      </div>

      <textarea
        className="resize-y rounded-lg border border-border bg-canvas px-3 py-2.5 text-base text-foreground outline-none focus:border-primary sm:text-sm"
        placeholder="What can we improve?"
        value={message}
        onChange={e => setMessage(e.target.value)}
        rows={5}
      />

      {error && <div className="font-semibold text-red-600">{error}</div>}

      <div className="mt-2 flex gap-2">
        <button
          className="cursor-pointer rounded-lg border-none bg-[linear-gradient(135deg,var(--primary-color),var(--secondary-color))] px-3.5 py-2.5 font-bold text-white disabled:opacity-60"
          type="submit"
          disabled={loading}
        >
          {loading ? 'Sending…' : 'Send Feedback'}
        </button>
        <button
          className="cursor-pointer rounded-lg border border-border bg-transparent px-3 py-2 text-foreground hover:bg-foreground/5"
          type="button"
          onClick={resetForm}
        >
          Clear
        </button>
      </div>
    </form>
  );
}
