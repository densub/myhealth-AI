import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import AdminNav from '../components/AdminNav';
import { ensureFacilityBootstrap, fetchAdminResidents, postAdminResident } from '../api';

export default function AdminDashboard() {
  const [rows, setRows] = useState([]);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('name_asc');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      setRows(await fetchAdminResidents());
    } catch (e) {
      setError(e.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await ensureFacilityBootstrap();
      } catch {
        /* ignore */
      }
      load();
    })();
  }, [load]);

  const create = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await postAdminResident({ name: name.trim(), room_number: '' });
      setName('');
      await load();
    } catch (err) {
      setError(err.message || 'Create failed');
    }
  };

  const filtered = (() => {
    const term = q.trim().toLowerCase();
    let out = Array.isArray(rows) ? [...rows] : [];
    if (term) {
      out = out.filter((r) => {
        const hay = `${r.name || ''} ${r.room_number || ''} ${r.status || ''}`.toLowerCase();
        return hay.includes(term);
      });
    }
    if (status !== 'all') {
      out = out.filter((r) => String(r.status || '').toLowerCase() === status);
    }
    const cmpStr = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true });
    out.sort((a, b) => {
      if (sort === 'room_asc') return cmpStr(a.room_number, b.room_number) || cmpStr(a.name, b.name);
      if (sort === 'status_asc') return cmpStr(a.status, b.status) || cmpStr(a.name, b.name);
      if (sort === 'status_desc') return cmpStr(b.status, a.status) || cmpStr(a.name, b.name);
      return cmpStr(a.name, b.name);
    });
    return out;
  })();

  return (
    <div className="max-w-4xl space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Residents</h1>
        <p className="mt-1 text-sm text-slate-600">Search, filter, and open a resident record to manage consent and medical documents.</p>
      </div>

      <AdminNav />

      {error && <p className="text-sm text-red-700">{error}</p>}

      <section className="premium-card rounded-2xl p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-[220px] flex-1 text-sm font-medium text-slate-700">
            Search
            <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                className="w-full text-sm outline-none"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name, room, status…"
              />
            </div>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Status
            <select
              className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">All</option>
              <option value="active">active</option>
              <option value="deceased">deceased</option>
              <option value="discharged">discharged</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Sort
            <select
              className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="name_asc">Name (A→Z)</option>
              <option value="room_asc">Room (ascending)</option>
              <option value="status_asc">Status (A→Z)</option>
              <option value="status_desc">Status (Z→A)</option>
            </select>
          </label>
        </div>
        <p className="mt-3 text-xs text-slate-500">{filtered.length} resident(s) shown.</p>
      </section>

      <form onSubmit={create} className="premium-card flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <label className="min-w-[200px] flex-1 text-sm font-medium text-slate-700">
          New resident name
          <input
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Full name"
          />
        </label>
        <button
          type="submit"
          disabled={!name.trim()}
          className="rounded-full bg-blue-950 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-900 disabled:opacity-40"
        >
          Add resident
        </button>
      </form>
      {loading ? <p className="text-sm text-slate-500">Loading…</p> : null}
      <ul className="space-y-2">
        {filtered.map((r) => (
          <li key={r.id} className="premium-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <div>
              <p className="m-0 font-medium text-slate-900">{r.name}</p>
              <p className="m-0 text-xs text-slate-500">
                Room {r.room_number || '—'} · {r.status}
              </p>
            </div>
            <Link
              to={`/app/admin/residents/${r.id}`}
              className="text-sm font-semibold text-blue-900 hover:underline"
            >
              Open
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
