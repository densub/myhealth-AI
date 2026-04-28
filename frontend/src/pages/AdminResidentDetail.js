import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AdminNav from '../components/AdminNav';
import {
  deleteAdminResident,
  deleteAdminResidentConsent,
  downloadDocument,
  ensureFacilityBootstrap,
  fetchAdminResident,
  fetchAdminResidentConsents,
  fetchAdminResidentDocuments,
  postAdminResidentConsentInvite,
  putAdminResident,
  uploadAdminResidentDocument,
} from '../api';

export default function AdminResidentDetail() {
  const { residentId } = useParams();
  const navigate = useNavigate();
  const [row, setRow] = useState(null);
  const [consents, setConsents] = useState([]);
  const [docs, setDocs] = useState([]);
  const [docComment, setDocComment] = useState('');
  const [email, setEmail] = useState('');
  const [form, setForm] = useState({ name: '', dob: '', room_number: '', status: 'active', ehr_resident_id: '' });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!residentId) return;
    setError('');
    try {
      const r = await fetchAdminResident(residentId);
      setRow(r);
      setForm({
        name: r.name || '',
        dob: r.dob || '',
        room_number: r.room_number || '',
        status: r.status || 'active',
        ehr_resident_id: r.ehr_resident_id || '',
      });
      setConsents(await fetchAdminResidentConsents(residentId));
      setDocs(await fetchAdminResidentDocuments(residentId));
    } catch (e) {
      setError(e.message || 'Failed to load');
    }
  }, [residentId]);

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

  const invite = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await postAdminResidentConsentInvite(residentId, email.trim());
      setEmail('');
      await load();
    } catch (err) {
      setError(err.message || 'Invite failed');
    }
  };

  const saveResident = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await putAdminResident(residentId, {
        name: form.name || undefined,
        dob: form.dob || undefined,
        room_number: form.room_number || undefined,
        status: form.status || undefined,
        ehr_resident_id: form.ehr_resident_id || undefined,
      });
      await load();
    } catch (err) {
      setError(err.message || 'Save failed');
    }
  };

  const discharge = async () => {
    if (!window.confirm('Mark resident as discharged (soft archive)?')) return;
    setError('');
    try {
      await deleteAdminResident(residentId);
      navigate('/app/admin');
    } catch (err) {
      setError(err.message || 'Discharge failed');
    }
  };

  const revoke = async (cid) => {
    if (!window.confirm('Revoke this consent?')) return;
    setError('');
    try {
      await deleteAdminResidentConsent(residentId, cid);
      await load();
    } catch (err) {
      setError(err.message || 'Revoke failed');
    }
  };

  const uploadDoc = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError('');
    try {
      await uploadAdminResidentDocument(residentId, f, docComment.trim());
      setDocComment('');
      await load();
    } catch (err) {
      setError(err.message || 'Upload failed');
    }
  };

  const download = async (doc) => {
    setError('');
    try {
      const { blob, filename } = await downloadDocument(doc.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || doc.filename || 'document';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Download failed');
    }
  };

  if (!row) {
    return (
      <div className="max-w-3xl">
        <Link to="/app/admin/residents" className="text-sm text-blue-900 hover:underline">
          ← Residents
        </Link>
        {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : <p className="mt-4 text-sm text-slate-500">Loading…</p>}
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <AdminNav />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">{row.name}</h1>
          <p className="text-sm text-slate-600">
            Room {row.room_number || '—'} · {row.status}
          </p>
        </div>
        <button
          type="button"
          onClick={discharge}
          className="rounded-full border border-red-200 px-4 py-2 text-sm font-semibold text-red-800 hover:bg-red-50"
        >
          Discharge
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}

      <section className="premium-card rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Resident record</h2>
        <form onSubmit={saveResident} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Name
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            DOB
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={form.dob}
              onChange={(e) => setForm((f) => ({ ...f, dob: e.target.value }))}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Room
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={form.room_number}
              onChange={(e) => setForm((f) => ({ ...f, room_number: e.target.value }))}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Status
            <select
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={form.status}
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
            >
              <option value="active">active</option>
              <option value="deceased">deceased</option>
              <option value="discharged">discharged</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            EHR resident ID (for ingest)
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={form.ehr_resident_id}
              onChange={(e) => setForm((f) => ({ ...f, ehr_resident_id: e.target.value }))}
            />
          </label>
          <button type="submit" className="sm:col-span-2 rounded-full bg-blue-950 hover:bg-blue-900 shadow-sm px-4 py-2 text-sm font-semibold text-white">
            Save changes
          </button>
        </form>
      </section>

      <section className="premium-card rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Invite family member</h2>
        <form onSubmit={invite} className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            required
            className="min-w-[220px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
            placeholder="family@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="rounded-full bg-blue-950 hover:bg-blue-900 shadow-sm px-4 py-2 text-sm font-semibold text-white">
            Send invite
          </button>
        </form>
      </section>

      <section className="premium-card rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Consent records</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {consents.length === 0 && <li className="text-slate-500">None yet.</li>}
          {consents.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2">
              <div>
                <span className="font-medium text-slate-800">{c.status}</span>
                {c.invite_email ? <span className="ml-2 text-slate-600">{c.invite_email}</span> : null}
              </div>
              <button
                type="button"
                onClick={() => revoke(c.id)}
                className="text-xs font-semibold text-red-700 hover:underline"
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="premium-card rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Medical records</h2>
        <p className="mt-1 text-sm text-slate-600">
          Upload PDFs, images, or notes for this resident. Files are stored encrypted and are available to authorized
          staff/admins for this facility.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Optional note (shows in timeline/search)
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={docComment}
              onChange={(e) => setDocComment(e.target.value)}
              placeholder="e.g. Discharge summary, lab results, MAR update…"
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Upload file
            <input type="file" className="mt-1 block w-full text-sm" onChange={uploadDoc} />
          </label>
        </div>

        <div className="mt-4 space-y-2">
          {docs.length === 0 ? <p className="text-sm text-slate-500">No medical records uploaded yet.</p> : null}
          {docs.map((d) => (
            <div
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-900 break-all">{d.filename || 'document'}</div>
                <div className="text-xs text-slate-500">
                  {d.created_at || '—'}
                  {d.comment ? <span className="text-slate-600"> · {d.comment}</span> : null}
                </div>
              </div>
              <button
                type="button"
                onClick={() => download(d)}
                className="text-xs font-semibold text-blue-900 hover:underline"
              >
                Download
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
