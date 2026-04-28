import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCcw } from 'lucide-react';
import { fetchAdminResidentTimeline } from '../api';

export default function AdminResidentTimelinePage({ resident }) {
  const residentId = resident?.id;
  const [events, setEvents] = useState([]);
  const [aiSummary, setAiSummary] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!residentId) return;
    setError('');
    setLoading(true);
    try {
      const j = await fetchAdminResidentTimeline(residentId);
      setEvents(j.events || []);
      setAiSummary(j.ai_summary || null);
    } catch (e) {
      setError(e.message || 'Failed to load timeline');
    } finally {
      setLoading(false);
    }
  }, [residentId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900">Medical timeline</h2>
          <p className="mt-1 text-sm text-slate-600">Recent events, documents, and daily logs for this resident.</p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          <RefreshCcw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {loading ? <p className="text-sm text-slate-500">Loading…</p> : null}

      {aiSummary ? (
        <section className="premium-card rounded-2xl p-5">
          <div className="flex items-center gap-2 text-slate-900">
            <Activity className="h-4 w-4" />
            <h3 className="font-display text-base font-semibold">Today’s AI summary</h3>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{aiSummary}</p>
        </section>
      ) : null}

      <section className="premium-card rounded-2xl p-5">
        <h3 className="font-display text-base font-semibold text-slate-900">Events</h3>
        <div className="mt-4 space-y-2">
          {events.length === 0 ? <p className="text-sm text-slate-500">No timeline events yet.</p> : null}
          {events.map((e) => (
            <div key={e.event_id} className="rounded-xl border border-slate-100 bg-white px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                  {e.category || 'event'}
                </span>
                <span className="text-xs text-slate-500">{e.date || '—'}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-slate-900">{e.summary}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

