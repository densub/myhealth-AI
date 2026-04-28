import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FileUp, LockKeyhole, Paperclip, Send } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { downloadDocument, fetchDocuments, uploadDocument } from '../api';

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export default function UploadPage() {
  const [file, setFile] = useState(null);
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [documents, setDocuments] = useState([]);
  const [docsLoading, setDocsLoading] = useState(true);

  const canSubmit = useMemo(() => !!file && !loading, [file, loading]);

  const loadDocs = async () => {
    setDocsLoading(true);
    try {
      const items = await fetchDocuments();
      setDocuments(items);
    } catch {
      setDocuments([]);
    } finally {
      setDocsLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, []);

  const onSubmit = async () => {
    if (!file) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const result = await uploadDocument(file, comment);
      setNotice(`Uploaded and indexed: ${result.summary || file.name}`);
      setFile(null);
      setComment('');
      await loadDocs();
    } catch (e) {
      setError('Upload failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const onDownload = async (docId) => {
    try {
      const { blob, filename } = await downloadDocument(docId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError('Download failed. Please try again.');
    }
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <PageHeader
        eyebrow="Secure upload"
        title="Upload health records and index them for search."
        description="Upload documents with an optional note. Files are stored encrypted at rest and embedded for record-grounded chat."
        meta={['Encrypted storage', 'Access controlled', 'Indexed for AI chat']}
      />

      {notice ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-6 py-4 text-sm text-emerald-700">{notice}</div>
      ) : null}
      {error ? (
        <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-6 py-4 text-sm text-rose-700">{error}</div>
      ) : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.45fr)]">
        <div className="premium-panel rounded-[34px] p-6">
          <div className="flex items-center gap-3">
            <div className="inline-flex rounded-2xl bg-indigo-50 p-3 text-indigo-700">
              <FileUp className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Choose a document</h3>
              <p className="text-sm text-slate-500">PDF, images, or text files.</p>
            </div>
          </div>

          <label className="mt-5 block cursor-pointer rounded-3xl border border-dashed border-slate-200 bg-white/70 px-6 py-8 text-center hover:bg-white">
            <input
              type="file"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              accept=".pdf,.png,.jpg,.jpeg,.txt,.md"
            />
            <div className="mx-auto flex max-w-md flex-col items-center gap-2">
              <Paperclip className="h-6 w-6 text-slate-400" />
              <p className="text-sm font-medium text-slate-700">
                {file ? file.name : 'Click to select a file'}
              </p>
              {file ? <p className="text-xs text-slate-500">{formatBytes(file.size)}</p> : null}
              <p className="text-xs text-slate-500">We’ll extract text, create embeddings, and add it to your timeline.</p>
            </div>
          </label>

          <div className="mt-6">
            <label className="text-sm font-medium text-slate-800">Optional comment</label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g., 'MRI report from last month', 'Discharge summary from ER visit'..."
              className="mt-2 w-full resize-none rounded-3xl border border-slate-200 bg-white/90 px-4 py-3 text-sm leading-6 text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
              rows={4}
              maxLength={600}
              disabled={loading}
            />
            <div className="mt-2 text-xs text-slate-500">{comment.length}/600</div>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={onSubmit}
              disabled={!canSubmit}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {loading ? 'Uploading…' : 'Upload & index'}
            </button>
            <div className="inline-flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              <LockKeyhole className="h-4 w-4" />
              Stored encrypted at rest
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="premium-card rounded-[28px] p-6">
            <h3 className="text-lg font-semibold text-slate-900">Recent uploads</h3>
            <p className="mt-1 text-sm text-slate-500">Download any file you previously uploaded.</p>
            <div className="mt-4 space-y-3">
              {docsLoading ? (
                <p className="text-sm text-slate-500">Loading…</p>
              ) : documents.length === 0 ? (
                <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">No documents uploaded yet.</p>
              ) : (
                documents.slice(0, 8).map((doc) => (
                  <div key={doc.id} className="rounded-2xl border border-slate-100 bg-slate-50/90 px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{doc.filename}</p>
                        <p className="mt-1 text-xs text-slate-500">{doc.created_at}</p>
                        {doc.comment ? <p className="mt-2 text-sm text-slate-700">{doc.comment}</p> : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => onDownload(doc.id)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        Download
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="premium-card rounded-[28px] p-6">
            <h3 className="text-lg font-semibold text-slate-900">Privacy and compliance</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              This upload flow enforces authentication, encrypts file content at rest, and indexes extracted text for record-grounded answers.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-slate-600">
              <li className="flex gap-2">
                <span className="mt-1 h-1.5 w-1.5 rounded-full bg-slate-400" />
                Access controlled via Google sign-in (Firebase)
              </li>
              <li className="flex gap-2">
                <span className="mt-1 h-1.5 w-1.5 rounded-full bg-slate-400" />
                Encryption key is never stored in the database
              </li>
              <li className="flex gap-2">
                <span className="mt-1 h-1.5 w-1.5 rounded-full bg-slate-400" />
                Audit logs are recorded for uploads/downloads and record queries
              </li>
            </ul>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

