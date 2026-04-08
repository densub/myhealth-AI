import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Clock3, Users, RefreshCcw, BellRing, ShieldCheck } from 'lucide-react';
import BodyDiagram from '../components/BodyDiagram';
import ChatOverlay from '../components/ChatOverlay';
import PageHeader from '../components/PageHeader';
import { decidePatientAccessRequest, fetchBodyAreas, fetchPatientAccessRequests, fetchTimeline } from '../api';
import { useExperience } from '../context/ExperienceContext';

function formatDate(dateStr) {
  if (dateStr === 'unknown') return 'Date unknown';
  if (dateStr?.length === 8) {
    const y = dateStr.slice(0, 4), m = dateStr.slice(4, 6), d = dateStr.slice(6, 8);
    return new Date(`${y}-${m}-${d}`).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  return dateStr || '';
}

export default function HomePage() {
  const [bodyAreas, setBodyAreas] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [accessRequests, setAccessRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatEvent, setChatEvent] = useState(null);
  const [chatAreaContext, setChatAreaContext] = useState(null);
  const [updatingRequestId, setUpdatingRequestId] = useState(null);
  const { viewerRole } = useExperience();

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [areas, events, requests] = await Promise.all([
        fetchBodyAreas(),
        fetchTimeline(),
        fetchPatientAccessRequests(),
      ]);
      setBodyAreas(areas);
      setTimeline(events);
      setAccessRequests(requests);
    } catch {
      setBodyAreas([]);
      setTimeline([]);
      setAccessRequests([]);
      setError('Your records could not be loaded right now. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openChat = (payload) => {
    if (payload?.event_id) {
      setChatEvent(payload);
      setChatAreaContext(null);
    } else if (payload?.areaContext) {
      setChatAreaContext(payload.areaContext);
      setChatEvent(null);
    }
    setChatOpen(true);
  };

  const latestRecord = timeline[0];
  const careTeamCount = new Set(timeline.map((event) => event.doctor).filter(Boolean)).size;
  const carePlaceCount = new Set(timeline.map((event) => event.location).filter(Boolean)).size;
  const roleCopy = viewerRole === 'caregiver' ? 'for the person you support' : 'for you';
  const pendingAccessRequests = accessRequests.filter((item) => item.status === 'pending');

  const handleRequestDecision = async (requestId, decision) => {
    try {
      setNotice('');
      setUpdatingRequestId(requestId);
      await decidePatientAccessRequest(requestId, decision);
      await loadData();
      setNotice(decision === 'approved' ? 'Access approved. The clinic can now review that record.' : 'Access declined. The clinic will remain blocked from that record.');
    } finally {
      setUpdatingRequestId(null);
    }
  };

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4 }}
      >
        <PageHeader
          eyebrow="Body overview"
          title="See your health records through the body overview."
          description={`Start with the body map to explore where records exist ${roleCopy}, then open details or ask focused questions when you need more context.`}
          meta={[
            'Record-grounded AI assistant',
            latestRecord ? `Latest record ${formatDate(latestRecord.date)}` : 'Waiting for first record',
            viewerRole === 'caregiver' ? 'Caregiver mode active' : 'Patient mode active',
          ]}
        />

        <div className="mb-8 grid gap-4 md:grid-cols-3">
          <div className="premium-card rounded-3xl p-5">
            <div className="flex items-center gap-3">
              <Clock3 className="h-5 w-5 text-indigo-600" />
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-400">Latest record</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">{latestRecord ? formatDate(latestRecord.date) : 'No records yet'}</p>
              </div>
            </div>
          </div>
          <div className="premium-card rounded-3xl p-5">
            <div className="flex items-center gap-3">
              <Users className="h-5 w-5 text-indigo-600" />
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-400">Care team</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">{careTeamCount} provider{careTeamCount === 1 ? '' : 's'}</p>
              </div>
            </div>
          </div>
          <div className="premium-card rounded-3xl p-5">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-400">Care places</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">{carePlaceCount} location{carePlaceCount === 1 ? '' : 's'}</p>
              <p className="mt-1 text-xs text-slate-500">{timeline.length} total records loaded</p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-24">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
              className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full"
            />
          </div>
        ) : error ? (
          <div className="premium-card rounded-[28px] border-rose-200 bg-rose-50/80 px-6 py-8 text-center">
            <p className="font-medium text-rose-700">{error}</p>
            <button
              type="button"
              onClick={loadData}
              className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-rose-700 shadow-sm hover:bg-rose-100"
            >
              <RefreshCcw className="h-4 w-4" />
              Retry
            </button>
          </div>
        ) : (
          <section className="space-y-4">
            {notice ? (
              <div className="premium-card rounded-[24px] border-emerald-200 bg-emerald-50/90 px-5 py-4 text-sm text-emerald-700">
                {notice}
              </div>
            ) : null}

            {pendingAccessRequests.length > 0 && (
              <div className="premium-card rounded-[30px] p-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div>
                    <div className="inline-flex items-center gap-2 rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">
                      <BellRing className="h-3.5 w-3.5" />
                      Clinic access requests
                    </div>
                    <h3 className="mt-3 text-lg font-semibold text-slate-900">You control what clinics can open.</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      Clinics can discover that a record exists, but they cannot open it until you approve the request.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                    <ShieldCheck className="mr-2 inline h-4 w-4" />
                    HIPAA-style consent step
                  </div>
                </div>
                <div className="mt-5 grid gap-4 lg:grid-cols-2">
                  {pendingAccessRequests.map((request) => (
                    <div key={request.id} className="rounded-2xl border border-slate-100 bg-slate-50/90 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">
                          {request.clinic_name}
                        </span>
                        <span className="text-xs text-slate-400">{request.requested_at}</span>
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-900">
                        {request.record?.record_label || 'Requested medical record'}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">{request.reason || 'The clinic requested this record for review.'}</p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleRequestDecision(request.id, 'approved')}
                          disabled={updatingRequestId === request.id}
                          className="rounded-xl bg-slate-950 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {updatingRequestId === request.id ? 'Saving...' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRequestDecision(request.id, 'declined')}
                          disabled={updatingRequestId === request.id}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-center">
              <div className="premium-card rounded-3xl px-4 py-3 text-sm text-slate-600">
                <span className="text-rose-500 font-medium">Rose</span> shows where records exist. <span className="text-indigo-500 font-medium">Blue</span> shows what you are reviewing.
              </div>
            </div>
            <BodyDiagram
              bodyAreas={bodyAreas}
              onOpenChat={openChat}
              formatDate={formatDate}
            />
          </section>
        )}
      </motion.div>

      <ChatOverlay
        open={chatOpen}
        onClose={() => {
          setChatOpen(false);
          setChatEvent(null);
          setChatAreaContext(null);
        }}
        event={chatEvent}
        areaContext={chatAreaContext}
      />
    </>
  );
}
