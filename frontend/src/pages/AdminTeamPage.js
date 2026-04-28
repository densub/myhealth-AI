import React, { useCallback, useEffect, useState } from 'react';
import AdminNav from '../components/AdminNav';
import {
  deleteAdminStaffRecord,
  ensureFacilityBootstrap,
  fetchAdminStaff,
  fetchAdminStaffAssignments,
  postAdminStaff,
  putAdminStaffAssignments,
} from '../api';

const MOCK_STAFF_ROLES = ['care_staff', 'nurse', 'activities', 'read_only', 'admin'];

function staffColumnLabel(rows, firebaseUid) {
  const u = rows.find((r) => r.firebase_uid === firebaseUid);
  if (u?.email) return u.email;
  if (firebaseUid?.startsWith('pending:')) return 'Pending invite';
  return `${(firebaseUid || '').slice(0, 10)}…`;
}

export default function AdminTeamPage() {
  const [rows, setRows] = useState([]);
  const [email, setEmail] = useState('');
  const [staffAccessScope, setStaffAccessScope] = useState('assigned');
  const [mockStaffRole, setMockStaffRole] = useState('care_staff');
  const [adminUid, setAdminUid] = useState('');
  const [legacyUid, setLegacyUid] = useState('');
  const [legacyRole, setLegacyRole] = useState('staff');
  const [error, setError] = useState('');
  const [assignResidents, setAssignResidents] = useState([]);
  const [assignStaffUids, setAssignStaffUids] = useState([]);
  const [assignMap, setAssignMap] = useState({});

  const load = useCallback(async () => {
    setError('');
    try {
      await ensureFacilityBootstrap();
      const list = await fetchAdminStaff();
      setRows(list);
      const a = await fetchAdminStaffAssignments();
      setAssignResidents(a.residents || []);
      setAssignStaffUids(a.staff_firebase_uids || []);
      setAssignMap(a.assignments || {});
    } catch (e) {
      setError(e.message || 'Failed to load');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const inviteStaff = async (e) => {
    e.preventDefault();
    setError('');
    const em = email.trim().toLowerCase();
    if (!em) {
      setError('Work email is required to invite staff.');
      return;
    }
    try {
      await postAdminStaff({
        email: em,
        role: 'staff',
        staff_access_scope: staffAccessScope,
        mock_staff_role: mockStaffRole,
      });
      setEmail('');
      await load();
    } catch (err) {
      setError(err.message || 'Invite failed');
    }
  };

  const addFacilityAdmin = async (e) => {
    e.preventDefault();
    setError('');
    const uid = adminUid.trim();
    if (!uid) {
      setError('Firebase UID is required for a facility admin.');
      return;
    }
    try {
      await postAdminStaff({ firebase_uid: uid, role: 'facility_admin' });
      setAdminUid('');
      await load();
    } catch (err) {
      setError(err.message || 'Add admin failed');
    }
  };

  const addLegacyStaff = async (e) => {
    e.preventDefault();
    setError('');
    const uid = legacyUid.trim();
    if (!uid) {
      setError('Firebase UID is required for legacy staff.');
      return;
    }
    try {
      await postAdminStaff({
        firebase_uid: uid,
        role: legacyRole,
        staff_access_scope: staffAccessScope,
        mock_staff_role: mockStaffRole,
      });
      setLegacyUid('');
      await load();
    } catch (err) {
      setError(err.message || 'Add failed');
    }
  };

  const toggleAssign = (staffUid, residentId) => {
    setAssignMap((prev) => {
      const cur = new Set(prev[staffUid] || []);
      if (cur.has(residentId)) cur.delete(residentId);
      else cur.add(residentId);
      return { ...prev, [staffUid]: [...cur] };
    });
  };

  const saveAssignments = async () => {
    setError('');
    try {
      await putAdminStaffAssignments(assignMap);
      await load();
    } catch (err) {
      setError(err.message || 'Save failed');
    }
  };

  const remove = async (recordId, label) => {
    if (!window.confirm(`Remove ${label}?`)) return;
    setError('');
    try {
      await deleteAdminStaffRecord(recordId);
      await load();
    } catch (err) {
      setError(err.message || 'Remove failed');
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Facility team</h1>
      <p className="text-sm text-slate-600">
        Admins onboard staff by work email. Staff sign in with Google using that email to activate access. Use{' '}
        <strong>All residents</strong> for building-wide access, or <strong>Assigned only</strong> and pick residents in
        the matrix below. Mock roles label future permissions (not enforced yet).
      </p>
      <AdminNav />
      {error && <p className="text-sm text-red-700">{error}</p>}

      <form onSubmit={inviteStaff} className="premium-card flex flex-col gap-4 rounded-2xl p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <label className="min-w-[220px] flex-1 text-sm font-medium text-slate-700">
          Staff work email
          <input
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@facility.org"
            autoComplete="off"
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Resident access
          <select
            className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
            value={staffAccessScope}
            onChange={(e) => setStaffAccessScope(e.target.value)}
          >
            <option value="assigned">Assigned residents only</option>
            <option value="all_residents">All residents in facility</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Mock role
          <select
            className="mt-1 block min-w-[140px] rounded-xl border border-slate-200 px-3 py-2 text-sm"
            value={mockStaffRole}
            onChange={(e) => setMockStaffRole(e.target.value)}
          >
            {MOCK_STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {r.replace('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-full bg-blue-950 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900"
        >
          Invite staff
        </button>
      </form>

      <form onSubmit={addFacilityAdmin} className="premium-card flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-base font-semibold text-slate-900">Add facility admin</h2>
          <p className="mt-1 text-xs text-slate-600">Requires the person&apos;s Firebase UID (full control: families, consents, staff).</p>
        </div>
        <label className="min-w-[200px] flex-1 text-sm font-medium text-slate-700">
          Firebase UID
          <input
            className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
            value={adminUid}
            onChange={(e) => setAdminUid(e.target.value)}
            placeholder="from Firebase console"
          />
        </label>
        <button
          type="submit"
          className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Add admin
        </button>
      </form>

      <details className="premium-card rounded-2xl p-4 text-sm">
        <summary className="cursor-pointer font-medium text-slate-800">Legacy: add by Firebase UID (testers)</summary>
        <form onSubmit={addLegacyStaff} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="min-w-[200px] flex-1 text-sm font-medium text-slate-700">
            Firebase UID
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              value={legacyUid}
              onChange={(e) => setLegacyUid(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Role
            <select
              className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={legacyRole}
              onChange={(e) => setLegacyRole(e.target.value)}
            >
              <option value="staff">staff</option>
              <option value="facility_admin">facility_admin</option>
            </select>
          </label>
          <button type="submit" className="rounded-full bg-slate-200 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-300">
            Add
          </button>
        </form>
      </details>

      <ul className="space-y-2">
        {rows.map((u) => (
          <li
            key={u.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium">{u.role}</span>
                {!u.onboarded ? (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900">Pending sign-in</span>
                ) : (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-900">Onboarded</span>
                )}
              </div>
              {u.email ? <div className="text-slate-800">{u.email}</div> : null}
              {u.role === 'staff' ? (
                <div className="text-xs text-slate-500">
                  Scope: {u.staff_access_scope === 'all_residents' ? 'all residents' : 'assigned only'} · Mock:{' '}
                  {u.mock_staff_role || '—'}
                </div>
              ) : null}
              <div className="font-mono text-[10px] text-slate-400 break-all">{u.firebase_uid}</div>
            </div>
            <button
              type="button"
              onClick={() => remove(u.id, u.email || u.firebase_uid)}
              className="shrink-0 text-xs font-semibold text-red-700 hover:underline"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>

      <section className="premium-card space-y-4 rounded-2xl p-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">Staff ↔ residents</h2>
        <p className="m-0 text-sm text-slate-600">
          When access is <strong>assigned only</strong>, check residents here (including before the staff member signs in
          — assignments carry over when they activate). Staff with <strong>all residents</strong> ignore this grid.
        </p>
        {assignStaffUids.length === 0 ? (
          <p className="text-sm text-slate-500">Invite or add at least one user with role &quot;staff&quot; to manage assignments.</p>
        ) : assignResidents.length === 0 ? (
          <p className="text-sm text-slate-500">Create residents from the admin home page first.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4 font-medium">Resident</th>
                  {assignStaffUids.map((suid) => (
                    <th key={suid} className="max-w-[140px] px-2 py-2 text-[11px] font-medium normal-case text-slate-600">
                      <span className="line-clamp-2" title={staffColumnLabel(rows, suid)}>
                        {staffColumnLabel(rows, suid)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assignResidents.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4 text-slate-900">
                      {r.name}
                      {r.room_number ? <span className="text-slate-500"> · {r.room_number}</span> : null}
                    </td>
                    {assignStaffUids.map((suid) => (
                      <td key={`${r.id}-${suid}`} className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={(assignMap[suid] || []).includes(r.id)}
                          onChange={() => toggleAssign(suid, r.id)}
                          aria-label={`Assign ${r.name} to ${staffColumnLabel(rows, suid)}`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {assignStaffUids.length > 0 && assignResidents.length > 0 && (
          <button
            type="button"
            onClick={saveAssignments}
            className="rounded-full bg-blue-950 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900"
          >
            Save assignments
          </button>
        )}
      </section>
    </div>
  );
}
