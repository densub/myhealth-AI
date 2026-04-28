import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';
import AdminResidentNav from '../components/AdminResidentNav';
import AdminResidentOverviewPage from './AdminResidentOverviewPage';
import AdminResidentTimelinePage from './AdminResidentTimelinePage';
import AdminResidentRecordsPage from './AdminResidentRecordsPage';
import { ensureFacilityBootstrap, fetchAdminResident } from '../api';

export default function AdminResidentPortal() {
  const { residentId } = useParams();
  const [resident, setResident] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!residentId) return;
    setError('');
    try {
      await ensureFacilityBootstrap();
      setResident(await fetchAdminResident(residentId));
    } catch (e) {
      setError(e.message || 'Failed to load resident');
    }
  }, [residentId]);

  useEffect(() => {
    load();
  }, [load]);

  const subtitle = useMemo(() => {
    if (!resident) return '';
    const bits = [];
    bits.push(`Room ${resident.room_number || '—'}`);
    bits.push(resident.status || '—');
    return bits.join(' · ');
  }, [resident]);

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link to="/app/admin/residents" className="text-sm font-medium text-blue-900 hover:underline">
            ← Residents
          </Link>
          <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-slate-900">
            {resident?.name || 'Resident'}
          </h1>
          <p className="text-sm text-slate-600">{subtitle}</p>
        </div>
      </div>

      <AdminResidentNav residentId={residentId} />

      {error && <p className="text-sm text-red-700">{error}</p>}
      {!resident && !error ? <p className="text-sm text-slate-500">Loading…</p> : null}

      {resident ? (
        <Routes>
          <Route index element={<AdminResidentOverviewPage resident={resident} />} />
          <Route path="timeline" element={<AdminResidentTimelinePage resident={resident} />} />
          <Route path="records" element={<AdminResidentRecordsPage resident={resident} />} />
        </Routes>
      ) : null}
    </div>
  );
}

