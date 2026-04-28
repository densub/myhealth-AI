import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';

const API_BASE =
  process.env.REACT_APP_API_BASE_URL ||
  (window.location.hostname === 'localhost' ? 'http://127.0.0.1:8000' : '/api');

export default function ConsentForm() {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState(null);
  const [guardianMode, setGuardianMode] = useState(false);
  const [poaFile, setPoaFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/consent/${encodeURIComponent(token)}`);
      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || res.statusText);
      }
      setInfo(await res.json());
    } catch (e) {
      setError(e.message || 'Could not load this invite.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    setSubmitting(true);
    setError('');
    try {
      const user = auth.currentUser;
      if (!user) {
        await signInWithPopup(auth, googleProvider);
      }
      const idToken = await auth.currentUser.getIdToken();
      let res;
      if (poaFile) {
        const form = new FormData();
        form.append('guardian_mode', guardianMode ? 'true' : 'false');
        form.append('poa_document', poaFile);
        res = await fetch(`${API_BASE}/consent/${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: form,
        });
      } else {
        res = await fetch(`${API_BASE}/consent/${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ guardian_mode: guardianMode }),
        });
      }
      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || res.statusText);
      }
      setDone(true);
    } catch (e) {
      setError(e.message || 'Submit failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="consent-page">
      <div className="consent-card">
        <h1>Family access consent</h1>
        {loading && <p className="muted">Loading invite…</p>}
        {error && <p className="error">{error}</p>}
        {!loading && info && !done && (
          <>
            <p>
              You were invited to follow care updates for{' '}
              <strong>{info.resident_display_name}</strong>.
            </p>
            {info.invite_email_hint && (
              <p className="muted">Invite sent to: {info.invite_email_hint}</p>
            )}
            <p className="muted small">Status: {info.status}</p>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={guardianMode}
                onChange={(e) => setGuardianMode(e.target.checked)}
              />
              <span>I am signing as legal guardian / health care proxy (if applicable).</span>
            </label>
            <label className="muted small" style={{ display: 'block', marginTop: 12 }}>
              Optional: upload power of attorney (PDF)
              <input type="file" accept=".pdf,application/pdf" onChange={(e) => setPoaFile(e.target.files?.[0] || null)} />
            </label>
            <p className="muted small">
              Sign in with Google to submit your consent. A facility administrator will review and activate
              access.
            </p>
            <button type="button" className="primary-btn" disabled={submitting} onClick={submit}>
              {submitting ? 'Submitting…' : 'Sign in & submit consent'}
            </button>
          </>
        )}
        {done && (
          <div>
            <p>Thank you. Your consent has been submitted for review.</p>
            <Link to="/">Return home</Link>
          </div>
        )}
      </div>
    </div>
  );
}
