import React, { useCallback, useEffect, useState } from 'react';
import {
  ensureFacilityBootstrap,
  confirmStaffAppointment,
  downloadDocument,
  fetchDocuments,
  fetchStaffMessageThreads,
  fetchStaffPendingAppointments,
  fetchStaffResidents,
  postStaffDailyLog,
  postStaffMessageReply,
  uploadDocument,
} from '../api';

export default function StaffDashboard() {
  const [residents, setResidents] = useState([]);
  const [residentId, setResidentId] = useState('');
  const [logSummary, setLogSummary] = useState('');
  const [pending, setPending] = useState([]);
  const [threads, setThreads] = useState([]);
  const [replyBy, setReplyBy] = useState({});
  const [error, setError] = useState('');
  const [documents, setDocuments] = useState([]);
  const [docFile, setDocFile] = useState(null);
  const [docComment, setDocComment] = useState('');
  const [logCategory, setLogCategory] = useState('general');

  const load = useCallback(async () => {
    setError('');
    try {
      const [r, p, t, rawDocs] = await Promise.all([
        fetchStaffResidents(),
        fetchStaffPendingAppointments(),
        fetchStaffMessageThreads(),
        fetchDocuments().catch(() => []),
      ]);
      const list = Array.isArray(r) ? r : [];
      setResidents(list);
      setPending((p && p.pending) || []);
      setThreads((t && t.threads) || []);
      setDocuments(Array.isArray(rawDocs) ? rawDocs : []);
      setResidentId((prev) => (prev && list.some((x) => x.id === prev) ? prev : list[0]?.id || ''));
    } catch (e) {
      setError(e.message || 'Failed to load');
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

  const submitLog = async (e) => {
    e.preventDefault();
    if (!residentId || !logSummary.trim()) return;
    setError('');
    try {
      await postStaffDailyLog(residentId, logSummary.trim(), logCategory);
      setLogSummary('');
    } catch (err) {
      setError(err.message || 'Log failed');
    }
  };

  const confirm = async (id) => {
    setError('');
    try {
      await confirmStaffAppointment(id);
      await load();
    } catch (err) {
      setError(err.message || 'Confirm failed');
    }
  };

  const submitDocument = async (e) => {
    e.preventDefault();
    if (!residentId || !docFile) {
      setError('Pick a resident and a file.');
      return;
    }
    setError('');
    try {
      await uploadDocument(docFile, docComment.trim(), residentId);
      setDocFile(null);
      setDocComment('');
      const raw = await fetchDocuments();
      setDocuments(Array.isArray(raw) ? raw : []);
    } catch (err) {
      setError(err.message || 'Upload failed');
    }
  };

  const downloadDoc = async (documentId) => {
    setError('');
    try {
      const { blob, filename } = await downloadDocument(documentId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Download failed');
    }
  };

  const sendReply = async (threadId) => {
    const body = (replyBy[threadId] || '').trim();
    if (!body) return;
    setError('');
    try {
      await postStaffMessageReply(threadId, body);
      setReplyBy((s) => ({ ...s, [threadId]: '' }));
      await load();
    } catch (err) {
      setError(err.message || 'Reply failed');
    }
  };

  return (
    <div className="max-w-4xl space-y-10">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">Staff workspace</h1>
        <p className="mt-1 text-sm text-slate-600">
          Daily logs, resident documents, appointment confirmations, and family messages. You only see residents your
          admin has assigned to you; admins see the whole facility.
        </p>
      </div>
      {residents.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          No residents are assigned to your account yet. Ask a facility admin to assign residents under{' '}
          <strong>Admin → Team & roles</strong>.
        </div>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}

      <section className="premium-card space-y-4 rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Daily log</h2>
        <form onSubmit={submitLog} className="space-y-3">
          <label className="block text-sm font-medium text-slate-700">
            Resident
            <select
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={residentId}
              onChange={(e) => setResidentId(e.target.value)}
            >
              {residents.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.room_number ? `· ${r.room_number}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Category
            <select
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={logCategory}
              onChange={(e) => setLogCategory(e.target.value)}
            >
              <option value="general">General</option>
              <option value="nursing">Nursing</option>
              <option value="activity">Activity</option>
              <option value="dietary">Dietary</option>
              <option value="incident">Incident</option>
            </select>
          </label>
          <textarea
            className="w-full rounded-xl border border-slate-200 p-3 text-sm"
            rows={4}
            placeholder="What happened today?"
            value={logSummary}
            onChange={(e) => setLogSummary(e.target.value)}
          />
          <button
            type="submit"
            className="rounded-full bg-blue-950 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900 disabled:opacity-40"
            disabled={!logSummary.trim()}
          >
            Save log
          </button>
        </form>
      </section>

      <section className="premium-card space-y-4 rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Resident documents</h2>
        <p className="m-0 text-sm text-slate-600">Upload to a resident (indexed for care context).</p>
        <form onSubmit={submitDocument} className="space-y-3">
          <label className="block text-sm font-medium text-slate-700">
            Resident
            <select
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={residentId}
              onChange={(e) => setResidentId(e.target.value)}
            >
              {residents.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.room_number ? `· ${r.room_number}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            File
            <input
              type="file"
              className="mt-1 block w-full text-sm text-slate-600"
              onChange={(e) => setDocFile(e.target.files?.[0] || null)}
            />
          </label>
          <input
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            placeholder="Comment (optional)"
            value={docComment}
            onChange={(e) => setDocComment(e.target.value)}
          />
          <button
            type="submit"
            className="rounded-full bg-blue-950 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900 disabled:opacity-40"
            disabled={!docFile}
          >
            Upload
          </button>
        </form>
        <ul className="space-y-2 border-t border-slate-100 pt-4">
          {documents.length === 0 && <p className="text-sm text-slate-500">No documents yet.</p>}
          {documents.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
            >
              <div>
                <p className="m-0 font-medium text-slate-900">{d.filename || d.id}</p>
                <p className="m-0 text-xs text-slate-500">
                  {d.created_at}
                  {d.resident_id ? ` · resident ${d.resident_id.slice(0, 8)}…` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadDoc(d.id)}
                className="rounded-full bg-blue-950 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Download
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="premium-card space-y-3 rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Pending appointment confirmations</h2>
        {pending.length === 0 && <p className="text-sm text-slate-500">None.</p>}
        <ul className="space-y-2">
          {pending.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm">
              <div>
                <p className="m-0 font-medium text-slate-900">{a.provider?.name || 'Provider'}</p>
                <p className="m-0 text-xs text-slate-500">{a.scheduled_time}</p>
              </div>
              <button
                type="button"
                onClick={() => confirm(a.id)}
                className="rounded-full bg-blue-950 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Confirm
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="premium-card space-y-4 rounded-2xl p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Family messages</h2>
        {threads.length === 0 && <p className="text-sm text-slate-500">No threads yet.</p>}
        {threads.map((th) => (
          <div key={th.thread_id} className="rounded-xl border border-slate-100 p-3">
            <p className="m-0 text-sm font-semibold text-slate-900">
              {th.resident_name}{' '}
              <span className="font-normal text-slate-500">({th.unread_count} unread)</span>
            </p>
            <textarea
              className="mt-2 w-full rounded-lg border border-slate-200 p-2 text-sm"
              rows={2}
              placeholder="Reply to family…"
              value={replyBy[th.thread_id] || ''}
              onChange={(e) => setReplyBy((s) => ({ ...s, [th.thread_id]: e.target.value }))}
            />
            <button
              type="button"
              onClick={() => sendReply(th.thread_id)}
              className="mt-2 rounded-full bg-blue-950 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-900"
            >
              Send reply
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
