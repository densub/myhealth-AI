import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartPulse, ChevronRight } from 'lucide-react';
import { fetchCaretakerResidents } from '../api';

export default function CaretakerDashboard() {
  const [residents, setResidents] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchCaretakerResidents();
        if (!cancelled) setResidents(Array.isArray(data) ? data : []);
      } catch (e) {
        if (!cancelled) setError(e.message || 'Could not load residents.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page-header-main max-w-3xl">
      <div className="page-header">
        <p className="page-eyebrow">Family access</p>
        <h2 className="page-title">Residents you follow</h2>
        <p className="section-copy">
          Open a resident to see their timeline, medications, care team directory, appointments, and insurance
          we have on file.
        </p>
      </div>

      {loading && <p className="section-copy">Loading…</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}

      {!loading && !error && residents.length === 0 && (
        <div className="premium-card rounded-2xl p-6">
          <p className="section-copy m-0">
            No linked residents yet. When a facility invites you and completes approval, they will appear here.
          </p>
        </div>
      )}

      <ul className="flex flex-col gap-3">
        {residents.map((r) => (
          <li key={r.resident_id}>
            <Link
              to={`/app/family/${r.resident_id}`}
              className="premium-card flex items-center justify-between gap-4 rounded-2xl p-5 transition hover:shadow-md"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-900">
                  <HeartPulse className="h-5 w-5" />
                </span>
                <div>
                  <p className="m-0 font-semibold text-slate-900">{r.name}</p>
                  <p className="m-0 text-sm text-slate-500">
                    {r.room_number ? `Room ${r.room_number}` : 'Resident'} · {r.status || 'active'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
