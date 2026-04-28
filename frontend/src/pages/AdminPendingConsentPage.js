import React, { useCallback, useEffect, useState } from 'react';
import AdminNav from '../components/AdminNav';
import {
  ensureFacilityBootstrap,
  fetchAdminConsentPending,
  postAdminConsentApprove,
  postAdminConsentReject,
} from '../api';

export default function AdminPendingConsentPage() {
  const [rows, setRows] = useState([]);
  const [rejectReason, setRejectReason] = useState({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      await ensureFacilityBootstrap();
      setRows(await fetchAdminConsentPending());
    } catch (e) {
      setError(e.message || 'Failed to load');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const approve = async (cid) => {
    setError('');
    try {
      await postAdminConsentApprove(cid);
      await load();
    } catch (e) {
      setError(e.message || 'Approve failed');
    }
  };

  const reject = async (cid) => {
    setError('');
    try {
      await postAdminConsentReject(cid, rejectReason[cid] || '');
      setRejectReason((r) => ({ ...r, [cid]: '' }));
      await load();
    } catch (e) {
      setError(e.message || 'Reject failed');
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Pending consent approvals</h1>
      <p className="text-sm text-slate-600">Review submissions from families and approve or reject access.</p>
      <AdminNav />
      {error && <p className="text-sm text-red-700">{error}</p>}
      {rows.length === 0 && <p className="text-sm text-slate-500">No pending items.</p>}
      <ul className="space-y-4">
        {rows.map((r) => (
          <li key={r.consent_id} className="premium-card rounded-2xl p-4 text-sm">
            <p className="m-0 font-semibold text-slate-900">{r.resident_name}</p>
            <p className="m-0 text-slate-600">
              Consent {r.consent_id.slice(0, 8)}… · {r.invite_email}
            </p>
            <p className="m-0 text-xs text-slate-500">Caretaker UID: {r.caretaker_uid}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => approve(r.consent_id)}
                className="rounded-full bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-800"
              >
                Approve
              </button>
              <input
                className="min-w-[160px] flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                placeholder="Reject reason (optional)"
                value={rejectReason[r.consent_id] || ''}
                onChange={(e) => setRejectReason((x) => ({ ...x, [r.consent_id]: e.target.value }))}
              />
              <button
                type="button"
                onClick={() => reject(r.consent_id)}
                className="rounded-full bg-red-700 px-4 py-1.5 text-xs font-semibold text-white"
              >
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
