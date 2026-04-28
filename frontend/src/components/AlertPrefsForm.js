import React, { useEffect, useState } from 'react';
import { fetchAlertPrefs, putAlertPrefs } from '../api';

export default function AlertPrefsForm({ residentId }) {
  const [minCriticality, setMinCriticality] = useState('urgent');
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const j = await fetchAlertPrefs(residentId);
        if (!cancelled) {
          setMinCriticality(j.min_criticality || 'urgent');
          setEmail(j.email || '');
        }
      } catch (e) {
        if (!cancelled) setStatus(e.message || 'Failed to load');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [residentId]);

  const save = async (e) => {
    e.preventDefault();
    setStatus('');
    try {
      await putAlertPrefs(residentId, { min_criticality: minCriticality, email });
      setStatus('Saved.');
    } catch (err) {
      setStatus(err.message || 'Save failed');
    }
  };

  if (loading) return <p className="text-sm text-slate-500">Loading notification settings…</p>;

  return (
    <form onSubmit={save} className="max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="font-display text-base font-semibold text-slate-900">Alert sensitivity</h3>
      <p className="text-sm text-slate-600">
        Choose the lowest severity of email alerts you want to receive for this resident.
      </p>
      <label className="block text-sm font-medium text-slate-700">
        Threshold
        <select
          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          value={minCriticality}
          onChange={(ev) => setMinCriticality(ev.target.value)}
        >
          <option value="urgent">Urgent only</option>
          <option value="routine">Routine + urgent</option>
        </select>
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Alert email
        <input
          className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          value={email}
          onChange={(ev) => setEmail(ev.target.value)}
          type="email"
          placeholder="you@example.com"
        />
      </label>
      {status ? <p className="text-sm text-slate-600">{status}</p> : null}
      <button
        type="submit"
        className="rounded-full bg-blue-950 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900"
      >
        Save preferences
      </button>
    </form>
  );
}
