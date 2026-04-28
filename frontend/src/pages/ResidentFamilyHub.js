import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AIRecommendationCard from '../components/AIRecommendationCard';
import AlertPrefsForm from '../components/AlertPrefsForm';
import TimelineCard from '../components/TimelineCard';
import {
  downloadDocument,
  fetchCaretakerAppointments,
  fetchCaretakerDocuments,
  fetchCaretakerInsurance,
  fetchCaretakerMedications,
  fetchCaretakerProviders,
  fetchCaretakerTimeline,
  fetchCaretakerMessages,
  fetchResidentAiChat,
  postCaretakerMessage,
  postResidentAiChat,
  putCaretakerInsurance,
  requestCaretakerAppointment,
  postAppointmentsSchedule,
  postProvidersSeed,
  uploadCaretakerDocument,
} from '../api';

const TABS = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'medications', label: 'Medications' },
  { id: 'providers', label: 'Providers' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'documents', label: 'Records' },
  { id: 'messages', label: 'Care team' },
  { id: 'ai', label: 'AI assistant' },
  { id: 'alerts', label: 'Alerts' },
];

export default function ResidentFamilyHub() {
  const { residentId } = useParams();
  const [tab, setTab] = useState('timeline');
  const [error, setError] = useState('');
  const [timeline, setTimeline] = useState([]);
  const [aiSummary, setAiSummary] = useState(null);
  const [medications, setMedications] = useState([]);
  const [providers, setProviders] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [insurance, setInsurance] = useState(null);
  const [messages, setMessages] = useState([]);
  const [msgBody, setMsgBody] = useState('');
  const [aiMessages, setAiMessages] = useState([]);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiConvId, setAiConvId] = useState(null);
  const [loading, setLoading] = useState(false);

  const [chief, setChief] = useState('');
  const [reqResult, setReqResult] = useState(null);
  const [pickProvider, setPickProvider] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  const [schedNote, setSchedNote] = useState('');
  const [residentDocs, setResidentDocs] = useState([]);
  const [hubDocComment, setHubDocComment] = useState('');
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
    if (!residentId) return;
    setError('');
    setLoading(true);
    try {
      if (tab === 'timeline') {
        const data = await fetchCaretakerTimeline(residentId);
        const ev = Array.isArray(data) ? data : data.events || [];
        setTimeline(ev);
        setAiSummary(data.ai_summary ?? null);
      }
      if (tab === 'medications') setMedications((await fetchCaretakerMedications(residentId)).medications || []);
      if (tab === 'providers') setProviders((await fetchCaretakerProviders(residentId)).providers || []);
      if (tab === 'appointments') {
        setAppointments((await fetchCaretakerAppointments(residentId)).appointments || []);
      }
      if (tab === 'insurance') {
        const j = await fetchCaretakerInsurance(residentId);
        setInsurance(j.insurance || null);
      }
      if (tab === 'documents') {
        const list = await fetchCaretakerDocuments(residentId);
        setResidentDocs(Array.isArray(list) ? list : []);
      }
      if (tab === 'messages') {
        const j = await fetchCaretakerMessages(residentId);
        setMessages(j.messages || []);
      }
      if (tab === 'ai') {
        const j = await fetchResidentAiChat(residentId);
        setAiMessages(j.messages || []);
        setAiConvId(j.conversation_id || null);
      }
    } catch (e) {
      setError(e.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [residentId, tab]);

  useEffect(() => {
    load();
  }, [load]);

  const submitAppointmentRequest = async (e) => {
    e.preventDefault();
    setReqResult(null);
    setError('');
    try {
      const data = await requestCaretakerAppointment(residentId, {
        chief_complaint: chief,
        preferred_zip: '10001',
        max_distance_km: 40,
        insurance_required: false,
        clinic_name: 'My Clinic',
      });
      setReqResult(data);
      setPickProvider(data.top3?.[0]?.provider_id || '');
      setChief('');
      setTab('appointments');
    } catch (err) {
      setError(err.message || 'Request failed');
    }
  };

  const scheduleVisit = async (e) => {
    e.preventDefault();
    if (!reqResult?.appointment_request_id || !pickProvider || !scheduleAt) {
      setError('Choose a provider and date/time.');
      return;
    }
    setError('');
    try {
      const iso = new Date(scheduleAt).toISOString();
      await postAppointmentsSchedule({
        appointment_request_id: reqResult.appointment_request_id,
        provider_id: pickProvider,
        scheduled_time: iso,
        note: schedNote || '',
      });
      setReqResult(null);
      setPickProvider('');
      setScheduleAt('');
      setSchedNote('');
      setAppointments((await fetchCaretakerAppointments(residentId)).appointments || []);
    } catch (err) {
      setError(err.message || 'Schedule failed');
    }
  };

  const uploadHubDoc = async (e) => {
    const f = e.target.files?.[0];
    if (!f || !residentId) return;
    setError('');
    try {
      await uploadCaretakerDocument(residentId, f, hubDocComment.trim());
      setHubDocComment('');
      e.target.value = '';
      setResidentDocs(await fetchCaretakerDocuments(residentId));
    } catch (err) {
      setError(err.message || 'Upload failed');
    }
  };

  const dlHubDoc = async (documentId, name) => {
    setError('');
    try {
      const { blob, filename } = await downloadDocument(documentId);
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

  const saveInsurance = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await putCaretakerInsurance(residentId, insForm);
      const j = await fetchCaretakerInsurance(residentId);
      setInsurance(j.insurance || null);
    } catch (err) {
      setError(err.message || 'Save failed');
    }
  };

  const sendCareMessage = async (e) => {
    e.preventDefault();
    if (!msgBody.trim()) return;
    setError('');
    try {
      await postCaretakerMessage(residentId, msgBody.trim());
      setMsgBody('');
      const j = await fetchCaretakerMessages(residentId);
      setMessages(j.messages || []);
    } catch (err) {
      setError(err.message || 'Send failed');
    }
  };

  const askAi = async (e) => {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setError('');
    try {
      const j = await postResidentAiChat(residentId, aiQuestion.trim(), aiConvId);
      setAiQuestion('');
      setAiConvId(j.conversation_id || aiConvId);
      const hist = await fetchResidentAiChat(residentId);
      setAiMessages(hist.messages || []);
    } catch (err) {
      setError(err.message || 'Chat failed');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/app/family" className="text-sm font-medium text-blue-900 hover:underline">
          ← All residents
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              tab === t.id ? 'bg-blue-950 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {loading && <p className="section-copy">Loading…</p>}

      {tab === 'timeline' && !loading && (
        <div className="space-y-4">
          <AIRecommendationCard summary={aiSummary} />
          {timeline.length === 0 && <p className="section-copy">No timeline events yet.</p>}
          <div className="space-y-3">
            {timeline.map((ev) => (
              <TimelineCard key={ev.event_id} event={ev} />
            ))}
          </div>
        </div>
      )}

      {tab === 'medications' && !loading && (
        <ul className="space-y-3">
          {medications.length === 0 && <p className="section-copy">No medication entries detected yet.</p>}
          {medications.map((m, i) => (
            <li key={`${m.source}-${m.id || m.event_id || i}`} className="premium-card rounded-xl p-4">
              <p className="m-0 text-xs text-slate-500">{m.source}</p>
              <p className="m-0 mt-1 text-slate-900">{m.text}</p>
            </li>
          ))}
        </ul>
      )}

      {tab === 'providers' && !loading && (
        <ul className="space-y-3">
          {providers.length === 0 && <p className="section-copy">No providers listed.</p>}
          {providers.map((p) => (
            <li key={p.id} className="premium-card rounded-xl p-4">
              <p className="m-0 font-semibold text-slate-900">{p.name}</p>
              <p className="m-0 text-sm text-slate-600">{p.specialty}</p>
              <p className="m-0 mt-2 text-sm text-slate-700">{p.phone}</p>
              <p className="m-0 text-sm text-slate-500">{p.address}</p>
            </li>
          ))}
        </ul>
      )}

      {tab === 'appointments' && !loading && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              onClick={async () => {
                setError('');
                try {
                  await postProvidersSeed();
                  setAppointments((await fetchCaretakerAppointments(residentId)).appointments || []);
                } catch (err) {
                  setError(err.message || 'Seed failed');
                }
              }}
            >
              Seed demo providers
            </button>
            <span className="text-xs text-slate-500">Uses POST /providers/seed (dev/demo).</span>
          </div>
          <form onSubmit={submitAppointmentRequest} className="premium-card space-y-3 rounded-xl p-4">
            <p className="m-0 text-sm font-semibold text-slate-900">Request an appointment</p>
            <textarea
              className="w-full rounded-lg border border-slate-200 p-3 text-sm"
              rows={3}
              placeholder="Brief reason for visit (e.g. follow-up headache)"
              value={chief}
              onChange={(e) => setChief(e.target.value)}
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-950 hover:bg-blue-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              disabled={!chief.trim()}
            >
              Get suggestions
            </button>
            {reqResult?.top3 && (
              <div className="space-y-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-800">
                <p className="m-0 font-medium">Suggested providers — request a time</p>
                <p className="m-0 mt-1 text-xs text-slate-500">Reference ID: {reqResult.appointment_request_id}</p>
                <label className="mt-2 block text-xs font-medium text-slate-600">
                  Provider
                  <select
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
                    value={pickProvider}
                    onChange={(e) => setPickProvider(e.target.value)}
                  >
                    {(reqResult.top3 || []).map((p) => (
                      <option key={p.provider_id} value={p.provider_id}>
                        {p.name} — {p.specialty}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-slate-600">
                  Date & time
                  <input
                    type="datetime-local"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
                    value={scheduleAt}
                    onChange={(e) => setScheduleAt(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-medium text-slate-600">
                  Note to facility (optional)
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
                    value={schedNote}
                    onChange={(e) => setSchedNote(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={scheduleVisit}
                  className="rounded-lg bg-blue-950 px-4 py-2 text-sm font-semibold text-white"
                >
                  Submit schedule request
                </button>
              </div>
            )}
          </form>
          <ul className="space-y-3">
            {appointments.length === 0 && <p className="section-copy">No appointments scheduled yet.</p>}
            {appointments.map((a) => (
              <li key={a.id} className="premium-card rounded-xl p-4">
                <p className="m-0 text-xs text-slate-500">{a.scheduled_time}</p>
                <p className="m-0 font-medium text-slate-900">{a.provider?.name}</p>
                <p className="m-0 text-sm text-slate-600">{a.status}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'documents' && !loading && (
        <div className="space-y-4">
          <div className="premium-card rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-sm text-slate-800">
            <p className="m-0 font-medium text-slate-900">Resident health records</p>
            <p className="m-0 mt-1 text-slate-600">
              Files here are stored encrypted for this person only. Staff and admins at the facility can also upload
              on your behalf; you only see this resident because you have active consent.
            </p>
          </div>
          <div className="premium-card space-y-3 rounded-xl p-4">
            <p className="m-0 text-sm font-semibold text-slate-900">Upload a file</p>
            <input
              className="w-full rounded-lg border border-slate-200 p-2 text-sm"
              placeholder="Optional note"
              value={hubDocComment}
              onChange={(e) => setHubDocComment(e.target.value)}
            />
            <label className="block text-sm text-slate-700">
              <span className="font-medium">Choose file</span>
              <input type="file" className="mt-1 block w-full text-sm" onChange={uploadHubDoc} />
            </label>
          </div>
          <ul className="space-y-2">
            {residentDocs.length === 0 && <p className="section-copy">No documents yet for this resident.</p>}
            {residentDocs.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
              >
                <div>
                  <p className="m-0 font-medium text-slate-900">{d.filename || d.id}</p>
                  <p className="m-0 text-xs text-slate-500">{d.created_at}</p>
                </div>
                <button
                  type="button"
                  className="text-sm font-medium text-blue-900 hover:underline"
                  onClick={() => dlHubDoc(d.id, d.filename)}
                >
                  Download
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'insurance' && !loading && (
        <div className="space-y-4">
          {insurance && (
            <div className="premium-card rounded-xl p-4 text-sm text-slate-800">
              <p className="m-0">
                <strong>{insurance.payer_name}</strong> · plan {insurance.plan_name || '—'}
              </p>
              <p className="m-0 mt-1 text-slate-600">Member ID (last 4): {insurance.member_id_last4}</p>
            </div>
          )}
          <form onSubmit={saveInsurance} className="premium-card space-y-3 rounded-xl p-4">
            <p className="m-0 text-sm font-semibold text-slate-900">{insurance ? 'Update coverage' : 'Add coverage'}</p>
            <input
              className="w-full rounded-lg border border-slate-200 p-2 text-sm"
              placeholder="Payer name"
              value={insForm.payer_name}
              onChange={(e) => setInsForm((s) => ({ ...s, payer_name: e.target.value }))}
            />
            <input
              className="w-full rounded-lg border border-slate-200 p-2 text-sm"
              placeholder="Member ID"
              value={insForm.member_id}
              onChange={(e) => setInsForm((s) => ({ ...s, member_id: e.target.value }))}
            />
            <input
              className="w-full rounded-lg border border-slate-200 p-2 text-sm"
              placeholder="Plan name (optional)"
              value={insForm.plan_name}
              onChange={(e) => setInsForm((s) => ({ ...s, plan_name: e.target.value }))}
            />
            <button type="submit" className="rounded-lg bg-blue-950 hover:bg-blue-900 px-4 py-2 text-sm font-medium text-white">
              Save
            </button>
          </form>
        </div>
      )}

      {tab === 'messages' && !loading && (
        <div className="space-y-4">
          <ul className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/50 p-3">
            {messages.length === 0 && <li className="text-sm text-slate-500">No messages yet.</li>}
            {messages.map((m, i) => (
              <li key={i} className="rounded-lg bg-white px-3 py-2 text-sm shadow-sm">
                <span className="text-xs font-semibold text-slate-500">{m.role}</span>
                <p className="m-0 mt-1 text-slate-800">{m.body}</p>
                {m.at && <p className="m-0 mt-1 text-[11px] text-slate-400">{m.at}</p>}
              </li>
            ))}
          </ul>
          <form onSubmit={sendCareMessage} className="flex flex-col gap-2 sm:flex-row">
            <input
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              placeholder="Message the care team…"
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
            />
            <button type="submit" className="rounded-full bg-blue-950 hover:bg-blue-900 px-5 py-2 text-sm font-semibold text-white">
              Send
            </button>
          </form>
        </div>
      )}

      {tab === 'ai' && !loading && (
        <div className="space-y-4">
          <ul className="max-h-96 space-y-2 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/50 p-3">
            {aiMessages.length === 0 && <li className="text-sm text-slate-500">Ask a question about this resident&apos;s recent records.</li>}
            {aiMessages.map((m, i) => (
              <li
                key={i}
                className={`rounded-lg px-3 py-2 text-sm ${
                  m.role === 'assistant' ? 'ml-4 bg-blue-50 text-slate-800' : 'mr-4 bg-white text-slate-900 shadow-sm'
                }`}
              >
                {m.content}
              </li>
            ))}
          </ul>
          <form onSubmit={askAi} className="flex flex-col gap-2 sm:flex-row">
            <input
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              placeholder="Ask about recent events…"
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
            />
            <button type="submit" className="rounded-full bg-blue-950 px-5 py-2 text-sm font-semibold text-white">
              Ask
            </button>
          </form>
        </div>
      )}

      {tab === 'alerts' && !loading && <AlertPrefsForm residentId={residentId} />}
    </div>
  );
}
