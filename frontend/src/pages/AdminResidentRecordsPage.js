import React, { useCallback, useEffect, useState } from 'react';
import { downloadDocument, fetchAdminResidentDocuments, uploadAdminResidentDocument } from '../api';

export default function AdminResidentRecordsPage({ resident }) {
  const residentId = resident?.id;
  const [docs, setDocs] = useState([]);
  const [docComment, setDocComment] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!residentId) return;
    setError('');
    setLoading(true);
    try {
      setDocs(await fetchAdminResidentDocuments(residentId));
    } catch (e) {
      setError(e.message || 'Failed to load records');
    } finally {
      setLoading(false);
    }
  }, [residentId]);

  useEffect(() => {
    load();
  }, [load]);

  const uploadDoc = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !residentId) return;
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

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900">Records</h2>
        <p className="mt-1 text-sm text-slate-600">Upload and review medical records for this resident.</p>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}

      <section className="premium-card rounded-2xl p-5">
        <h3 className="font-display text-base font-semibold text-slate-900">Upload medical record</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Optional note (shows in timeline/search)
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={docComment}
              onChange={(e) => setDocComment(e.target.value)}
              placeholder="e.g. Discharge summary, labs, MAR update…"
            />
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            File
            <input type="file" className="mt-1 block w-full text-sm" onChange={uploadDoc} />
          </label>
        </div>
      </section>

      <section className="premium-card rounded-2xl p-5">
        <h3 className="font-display text-base font-semibold text-slate-900">Files</h3>
        {loading ? <p className="mt-3 text-sm text-slate-500">Loading…</p> : null}
        <div className="mt-4 space-y-2">
          {docs.length === 0 && !loading ? <p className="text-sm text-slate-500">No records uploaded yet.</p> : null}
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

