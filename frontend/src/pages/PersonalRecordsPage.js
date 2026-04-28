import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchBodyAreas,
  fetchCategories,
  fetchConversation,
  fetchDocuments,
  fetchDoctors,
  fetchImaging,
  fetchLocations,
  fetchPersonalInsurance,
  fetchTimeline,
  postPersonalInsurance,
  sendEventQuery,
  sendGlobalChat,
  downloadDocument,
  downloadImagingStudy,
} from '../api';

const TABS = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'imaging', label: 'Imaging' },
  { id: 'body', label: 'Body areas' },
  { id: 'doctors', label: 'Doctors' },
  { id: 'locations', label: 'Locations' },
  { id: 'categories', label: 'Categories' },
  { id: 'insurance', label: 'My insurance' },
  { id: 'documents', label: 'Documents' },
  { id: 'chat', label: 'Global chat' },
];

export default function PersonalRecordsPage() {
  const [tab, setTab] = useState('timeline');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState(null);

  const [chatQ, setChatQ] = useState('');
  const [chatAns, setChatAns] = useState('');
  const [convId, setConvId] = useState(null);

  const [evQ, setEvQ] = useState('');
  const [evAns, setEvAns] = useState('');
  const [evId, setEvId] = useState('');

  const [insForm, setInsForm] = useState({
    payer_name: '',
    plan_name: '',
    member_id: '',
    group_id: '',
    phone: '',
    policy_holder: '',
    comment: '',
  });

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      if (tab === 'timeline') setPayload(await fetchTimeline());
      else if (tab === 'imaging') setPayload(await fetchImaging());
      else if (tab === 'body') setPayload(await fetchBodyAreas());
      else if (tab === 'doctors') setPayload(await fetchDoctors());
      else if (tab === 'locations') setPayload(await fetchLocations());
      else if (tab === 'categories') setPayload(await fetchCategories());
      else if (tab === 'insurance') {
        const j = await fetchPersonalInsurance();
        setPayload(j);
        if (j.insurance) {
          setInsForm((f) => ({
            ...f,
            payer_name: j.insurance.payer_name || '',
            plan_name: j.insurance.plan_name || '',
            member_id: '',
            group_id: '',
            phone: j.insurance.phone || '',
            policy_holder: j.insurance.policy_holder || '',
            comment: j.insurance.comment || '',
          }));
        }
      } else if (tab === 'documents') setPayload(await fetchDocuments());
      else if (tab === 'chat') {
        const cid = convId || localStorage.getItem('phr_global_conv_id');
        if (cid) {
          const c = await fetchConversation(cid);
          setPayload(c.messages || []);
        } else setPayload([]);
      }
    } catch (e) {
      setError(e.message || 'Request failed');
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [tab, convId]);

  useEffect(() => {
    load();
  }, [load]);

  const runChat = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const { answer, conversationId } = await sendGlobalChat(chatQ, convId);
      setChatAns(answer);
      if (conversationId) {
        setConvId(conversationId);
        localStorage.setItem('phr_global_conv_id', conversationId);
      }
      setChatQ('');
    } catch (err) {
      setError(err.message || 'Chat failed');
    }
  };

  const runEventQuery = async (e) => {
    e.preventDefault();
    if (!evId.trim()) return;
    setError('');
    try {
      setEvAns(await sendEventQuery(evId.trim(), evQ));
    } catch (err) {
      setError(err.message || 'Query failed');
    }
  };

  const saveIns = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await postPersonalInsurance(insForm);
      await load();
    } catch (err) {
      setError(err.message || 'Save failed');
    }
  };

  const dl = async (id, name) => {
    try {
      const { blob, filename } = await downloadDocument(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || name || 'download';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Download failed');
    }
  };

  const dlImaging = async (eventId) => {
    try {
      const { blob, filename } = await downloadImagingStudy(eventId);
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

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">My health vault</h1>
        <p className="text-sm text-slate-600">
          This area is only for your own optional personal health notes and legacy imports. It is not shared with
          facility staff or other families. Clinical records for a loved one in senior living live under{' '}
          <Link to="/app/family" className="font-medium text-blue-900 hover:underline">
            Family → choose a resident → Records
          </Link>
          , where uploads are tied to that person and consent.
        </p>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              tab === t.id ? 'bg-blue-950 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {loading && <p className="text-sm text-slate-500">Loading…</p>}

      {tab === 'timeline' && Array.isArray(payload) && (
        <ul className="space-y-2">
          {payload.map((ev) => (
            <li key={ev.event_id} className="rounded-xl border border-slate-100 bg-white px-3 py-2 text-sm">
              <span className="text-xs text-slate-500">{ev.date}</span>
              <p className="m-0 text-slate-900">{ev.summary}</p>
            </li>
          ))}
        </ul>
      )}

      {tab === 'imaging' && Array.isArray(payload) && (
        <ul className="space-y-2">
          {payload.map((im) => (
            <li key={im.event_id} className="rounded-xl border border-slate-100 px-3 py-2 text-sm">
              <p className="m-0 font-medium">{im.summary}</p>
              {im.has_image ? (
                <button
                  type="button"
                  className="text-xs text-blue-900 hover:underline"
                  onClick={() => dlImaging(im.event_id)}
                >
                  Download image
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {tab === 'body' && Array.isArray(payload) && (
        <ul className="space-y-2 text-sm">
          {payload.map((b) => (
            <li key={b.area} className="rounded-xl border border-slate-100 px-3 py-2">
              <strong>{b.area}</strong>
              <ul className="mt-1 list-disc pl-5">
                {(b.events || []).map((ev) => (
                  <li key={ev.event_id}>{ev.summary}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {(tab === 'doctors' || tab === 'locations' || tab === 'categories') && Array.isArray(payload) && (
        <ul className="space-y-2 text-sm">
          {payload.map((row) => (
            <li key={row.name} className="rounded-xl border border-slate-100 px-3 py-2">
              <strong>{row.name}</strong>
              <ul className="mt-1 list-disc pl-5">
                {(row.events || []).map((ev) => (
                  <li key={ev.event_id}>{ev.summary}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {tab === 'insurance' && (
        <div className="space-y-4">
          {payload?.insurance && (
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-sm">
              <p>
                <strong>{payload.insurance.payer_name}</strong>
              </p>
            </div>
          )}
          <form onSubmit={saveIns} className="space-y-2 rounded-xl border border-slate-100 p-4">
            <input
              className="w-full rounded-lg border px-2 py-1 text-sm"
              placeholder="Payer"
              value={insForm.payer_name}
              onChange={(e) => setInsForm((s) => ({ ...s, payer_name: e.target.value }))}
            />
            <input
              className="w-full rounded-lg border px-2 py-1 text-sm"
              placeholder="Member ID"
              value={insForm.member_id}
              onChange={(e) => setInsForm((s) => ({ ...s, member_id: e.target.value }))}
            />
            <button type="submit" className="rounded-full bg-blue-950 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900">
              Save personal insurance
            </button>
          </form>
        </div>
      )}

      {tab === 'documents' && Array.isArray(payload) && (
        <div className="space-y-3">
          <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            To add or retrieve facility-managed records for someone you care for, use the{' '}
            <Link to="/app/family" className="font-medium text-blue-900 hover:underline">
              family portal
            </Link>{' '}
            (resident-scoped, consent-protected). Below are only documents previously stored under your personal account.
          </p>
          <ul className="space-y-1 text-sm">
            {payload.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1">
                <span>{d.filename}</span>
                <button type="button" className="text-blue-900 hover:underline" onClick={() => dl(d.id, d.filename)}>
                  Download
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'chat' && (
        <div className="space-y-3">
          <form onSubmit={runChat} className="flex flex-col gap-2 sm:flex-row">
            <input
              className="flex-1 rounded-xl border px-3 py-2 text-sm"
              placeholder="Ask about your records…"
              value={chatQ}
              onChange={(e) => setChatQ(e.target.value)}
            />
            <button type="submit" className="rounded-full bg-blue-950 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900">
              Send
            </button>
          </form>
          {chatAns && <div className="rounded-xl border border-blue-100 bg-blue-50/80 p-3 text-sm text-slate-800">{chatAns}</div>}
        </div>
      )}

      <section className="rounded-xl border border-dashed border-slate-200 p-4">
        <h2 className="text-sm font-semibold text-slate-900">Event-scoped LLM query</h2>
        <p className="text-xs text-slate-500">POST /event/&#123;event_id&#125;/query</p>
        <form onSubmit={runEventQuery} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
          <input
            className="rounded-lg border px-2 py-1 text-sm"
            placeholder="event_id"
            value={evId}
            onChange={(e) => setEvId(e.target.value)}
          />
          <input
            className="flex-1 rounded-lg border px-2 py-1 text-sm"
            placeholder="Question"
            value={evQ}
            onChange={(e) => setEvQ(e.target.value)}
          />
          <button type="submit" className="rounded-full bg-slate-800 px-3 py-1.5 text-xs text-white">
            Query
          </button>
        </form>
        {evAns && <p className="mt-2 text-sm text-slate-800">{evAns}</p>}
      </section>
    </div>
  );
}
