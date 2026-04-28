import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Flag, RefreshCcw } from 'lucide-react';
import AdminNav from '../components/AdminNav';
import { ensureFacilityBootstrap, fetchAdminConsentPending, fetchAdminResidents } from '../api';

function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function triageForResident(r) {
  const t = hash01(`${r.id}:${r.name || ''}`);
  if ((r.status || '').toLowerCase() !== 'active') return { level: 'yellow', label: 'Not active', icon: Flag };
  if (t < 0.22) return { level: 'red', label: 'Critical follow-up', icon: AlertTriangle };
  if (t < 0.55) return { level: 'yellow', label: 'Needs review', icon: Flag };
  return { level: 'green', label: 'Stable today', icon: CheckCircle2 };
}

function levelStyles(level) {
  if (level === 'red') return { chip: 'bg-red-50 text-red-800 border-red-200', dot: 'bg-red-600' };
  if (level === 'yellow') return { chip: 'bg-amber-50 text-amber-900 border-amber-200', dot: 'bg-amber-500' };
  return { chip: 'bg-emerald-50 text-emerald-900 border-emerald-200', dot: 'bg-emerald-600' };
}

export default function AdminHomePage() {
  const [residents, setResidents] = useState([]);
  const [pendingConsents, setPendingConsents] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      await ensureFacilityBootstrap();
      const [rs, pc] = await Promise.all([fetchAdminResidents(), fetchAdminConsentPending()]);
      setResidents(rs || []);
      setPendingConsents(pc || []);
    } catch (e) {
      setError(e.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const triaged = useMemo(() => {
    const rows = (residents || []).map((r) => ({ ...r, triage: triageForResident(r) }));
    const rank = { red: 0, yellow: 1, green: 2 };
    rows.sort((a, b) => rank[a.triage.level] - rank[b.triage.level] || String(a.name || '').localeCompare(String(b.name || '')));
    return rows;
  }, [residents]);

  const counts = useMemo(() => {
    const c = { red: 0, yellow: 0, green: 0 };
    for (const r of triaged) c[r.triage.level] += 1;
    return c;
  }, [triaged]);

  const todaysMockAppointments = useMemo(() => {
    const active = triaged.filter((r) => (r.status || '').toLowerCase() === 'active');
    const n = Math.min(active.length, Math.max(0, Math.round(active.length * 0.25)));
    return { total: n, dueSoon: Math.round(n * 0.4) };
  }, [triaged]);

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Admin home</h1>
          <p className="mt-1 text-sm text-slate-600">
            A simple control center: approve requests, scan what’s critical, and keep the day moving.
          </p>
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

      <AdminNav />

      {error && <p className="text-sm text-red-700">{error}</p>}
      {loading ? <p className="text-sm text-slate-500">Loading…</p> : null}

      <section className="grid gap-4 md:grid-cols-3">
        <div className="premium-card rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Consent approvals</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{pendingConsents.length}</p>
          <p className="mt-1 text-sm text-slate-600">Pending items to approve or reject.</p>
        </div>
        <div className="premium-card rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Appointments (today)</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{todaysMockAppointments.total}</p>
          <p className="mt-1 text-sm text-slate-600">
            <span className="font-medium text-slate-800">{todaysMockAppointments.dueSoon}</span> due soon (mock).
          </p>
        </div>
        <div className="premium-card rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Resident triage</p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <span className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-red-800">
              <span className="h-2 w-2 rounded-full bg-red-600" />
              {counts.red} critical
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-900">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              {counts.yellow} flags
            </span>
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-900">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              {counts.green} stable
            </span>
          </div>
        </div>
      </section>

      <section className="premium-card rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-slate-900">Today’s focus</h2>
          <div className="inline-flex items-center gap-2 text-xs text-slate-500">
            <Clock className="h-3.5 w-3.5" />
            Mock feed (until we wire real alerts/appointments)
          </div>
        </div>
        <div className="mt-4 space-y-2">
          {triaged.length === 0 ? <p className="text-sm text-slate-500">No residents yet.</p> : null}
          {triaged.slice(0, 12).map((r) => {
            const { level, label, icon: Icon } = r.triage;
            const s = levelStyles(level);
            return (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${s.chip}`}>
                      <span className={`h-2 w-2 rounded-full ${s.dot}`} />
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </span>
                    <span className="font-semibold text-slate-900">{r.name}</span>
                    <span className="text-xs text-slate-500">Room {r.room_number || '—'}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Quick action: review meds, confirm appointment requests, or check family messages (mock suggestion).
                  </p>
                </div>
                <a className="text-xs font-semibold text-blue-900 hover:underline" href={`/app/admin/residents/${r.id}`}>
                  Open resident
                </a>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

