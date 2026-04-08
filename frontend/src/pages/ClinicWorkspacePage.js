import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Users, Scan, ClipboardList, BellRing, ShieldCheck, Download, MessageCircle } from 'lucide-react';
import {
  createClinicAccessRequest,
  fetchClinicApprovedRecords,
  fetchClinicDiscoverableRecords,
  fetchClinicAccessRequests,
  fetchClinicSummary,
  getClinicRecordDownloadUrl,
  sendClinicRecordQuery,
} from '../api';
import PageHeader from '../components/PageHeader';
import ChatOverlay from '../components/ChatOverlay';

function relativeLabel(createdAt) {
  if (!createdAt) return 'Recently';
  return createdAt;
}

const CLINIC_NAME = 'My Clinic';

function formatDate(dateStr) {
  if (!dateStr || dateStr === 'unknown') return 'Date unknown';
  if (dateStr.length === 8) {
    const y = dateStr.slice(0, 4);
    const m = dateStr.slice(4, 6);
    const d = dateStr.slice(6, 8);
    return new Date(`${y}-${m}-${d}`).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  return dateStr;
}

export default function ClinicWorkspacePage() {
  const [summary, setSummary] = useState(null);
  const [discoverableRecords, setDiscoverableRecords] = useState([]);
  const [requests, setRequests] = useState([]);
  const [approvedRecords, setApprovedRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [requestingRecordId, setRequestingRecordId] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);

  const loadClinicData = async () => {
    setLoading(true);
    try {
      const [summaryData, discoverableData, requestData, approvedData] = await Promise.all([
        fetchClinicSummary(CLINIC_NAME),
        fetchClinicDiscoverableRecords(CLINIC_NAME),
        fetchClinicAccessRequests(CLINIC_NAME),
        fetchClinicApprovedRecords(CLINIC_NAME),
      ]);
      setSummary(summaryData);
      setDiscoverableRecords(discoverableData);
      setRequests(requestData);
      setApprovedRecords(approvedData);
      setError('');
    } catch {
      setError('Clinic workspace could not be loaded right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClinicData();
  }, []);

  const pendingRequests = useMemo(
    () => requests.filter((item) => item.status === 'pending'),
    [requests]
  );

  const approvedCount = approvedRecords.length;

  const stats = [
    {
      label: 'Patient snapshots',
      value: summary?.patient_count ?? 0,
      icon: Users,
      tint: 'bg-indigo-50 text-indigo-600',
    },
    {
      label: 'Discoverable records',
      value: discoverableRecords.length > 0 ? discoverableRecords.length : (summary?.record_count ?? 0),
      icon: ClipboardList,
      tint: 'bg-emerald-50 text-emerald-600',
    },
    {
      label: 'Pending approvals',
      value: pendingRequests.length > 0 ? pendingRequests.length : (summary?.pending_request_count ?? 0),
      icon: BellRing,
      tint: 'bg-sky-50 text-sky-600',
    },
    {
      label: 'Approved records',
      value: approvedCount > 0 ? approvedCount : (summary?.approved_record_count ?? 0),
      icon: Scan,
      tint: 'bg-amber-50 text-amber-600',
    },
  ];

  const requestAccess = async (record) => {
    try {
      setError('');
      setNotice('');
      setRequestingRecordId(record.event_id);
      await createClinicAccessRequest({
        clinic_name: CLINIC_NAME,
        event_id: record.event_id,
        requested_scope: 'record_review',
        reason: `Requesting access to review ${record.record_label.toLowerCase()} for care planning and follow-up.`,
      });
      await loadClinicData();
      setNotice('Access request sent. The patient can now approve or decline it from the patient portal.');
    } catch (err) {
      setError('Could not submit access request right now.');
    } finally {
      setRequestingRecordId(null);
    }
  };

  const openApprovedRecordChat = (record) => {
    setSelectedRecord(record);
    setChatOpen(true);
  };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <PageHeader
        eyebrow="Clinic workspace"
        title="A review workspace built for billable clinical time."
        description="Charge clinics for workflow acceleration: discover important records, request patient-approved access, review what becomes available, and ask AI questions only on approved records."
        meta={[
          'Paid clinic workflow',
          'Patient and caregiver access remains free',
          'Patient consent gates access to sensitive records',
        ]}
        actions={
          <div className="premium-card rounded-3xl px-5 py-4 text-sm text-slate-600">
            Clinics pay for coordination, review speed, and AI-assisted preparation. Patients stay in control.
          </div>
        }
      />

      {loading ? (
        <div className="flex justify-center py-24">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
            className="h-12 w-12 rounded-full border-4 border-indigo-200 border-t-indigo-600"
          />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-6 py-5 text-rose-700">{error}</div>
      ) : (
        <div className="space-y-8">
          {notice ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-6 py-4 text-sm text-emerald-700">
              {notice}
            </div>
          ) : null}

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map(({ label, value, icon: Icon, tint }) => (
              <div key={label} className="premium-card rounded-[28px] p-5">
                <div className={`inline-flex rounded-xl p-3 ${tint}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <p className="mt-4 text-3xl font-bold text-slate-900">{value}</p>
                <p className="mt-1 text-sm text-slate-500">{label}</p>
              </div>
            ))}
          </section>

          <section className="grid gap-6 lg:grid-cols-2">
            <div className="premium-card rounded-[28px] p-6">
              <h3 className="text-lg font-semibold text-slate-900">Request queue</h3>
              <p className="mt-1 text-sm text-slate-500">Track which records the patient still needs to approve or decline.</p>
              <div className="mt-5 space-y-3">
                {pendingRequests.length === 0 ? (
                  <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">No pending patient approvals right now.</p>
                ) : (
                  pendingRequests.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-slate-100 bg-slate-50/90 px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-medium text-sky-700">
                          Pending approval
                        </span>
                        <span className="text-xs text-slate-400">{relativeLabel(item.requested_at)}</span>
                      </div>
                      <p className="mt-2 text-sm font-medium text-slate-800">{item.record?.record_label}</p>
                      <p className="mt-1 text-sm text-slate-600">{item.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="premium-card rounded-[28px] p-6">
              <h3 className="text-lg font-semibold text-slate-900">Approved records</h3>
              <p className="mt-1 text-sm text-slate-500">Once the patient approves, the clinic can review the record and ask AI questions about it.</p>
              <div className="mt-5 space-y-3">
                {approvedRecords.length === 0 ? (
                  <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">No approved records yet.</p>
                ) : (
                  approvedRecords.slice(0, 4).map((item) => (
                    <div key={item.event_id} className="rounded-2xl border border-slate-100 bg-slate-50/90 px-4 py-3">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-700">Approved</span>
                        <span>{formatDate(item.date)}</span>
                      </div>
                      <p className="mt-2 text-sm font-medium text-slate-800">{item.summary}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.doctor} • {item.location}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openApprovedRecordChat(item)}
                          className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Ask AI
                        </button>
                        {item.has_image && (
                          <a
                            href={getClinicRecordDownloadUrl(item.event_id, CLINIC_NAME)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download image
                          </a>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          <section className="premium-card rounded-[28px] p-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">Discoverable record signals</h3>
                <p className="mt-1 text-sm text-slate-500">
                  The clinic can see that a record exists and request access. Full details stay hidden until the patient approves.
                </p>
              </div>
              <div className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
                Patient consent required
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {discoverableRecords.map((record) => (
                <div key={record.event_id} className="rounded-2xl border border-slate-100 bg-slate-50/90 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">
                      {record.category}
                    </span>
                    <span className="text-xs text-slate-400">{formatDate(record.date)}</span>
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-900">{record.record_label}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {record.doctor} • {record.location}
                  </p>
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        record.access_status === 'approved'
                          ? 'bg-emerald-100 text-emerald-700'
                          : record.access_status === 'pending'
                          ? 'bg-sky-100 text-sky-700'
                          : record.access_status === 'declined'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {record.access_status === 'not_requested' ? 'Not requested' : record.access_status}
                    </span>
                    {record.access_status === 'approved' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const approved = approvedRecords.find((item) => item.event_id === record.event_id);
                          if (approved) openApprovedRecordChat(approved);
                        }}
                        className="rounded-xl bg-slate-950 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
                      >
                        Open
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => requestAccess(record)}
                        disabled={record.access_status === 'pending' || requestingRecordId === record.event_id}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {requestingRecordId === record.event_id ? 'Requesting...' : record.access_status === 'pending' ? 'Requested' : 'Request access'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      <ChatOverlay
        open={chatOpen}
        onClose={() => {
          setChatOpen(false);
          setSelectedRecord(null);
        }}
        event={selectedRecord}
        titleOverride={selectedRecord ? `Clinic review: ${selectedRecord.summary}` : undefined}
        subTitleOverride={selectedRecord ? 'Approved by patient for clinic review' : undefined}
        starterPromptsOverride={[
          'What should our clinic understand from this record?',
          'What follow-up questions should we ask the patient?',
          'How does this record connect to recent concerns or imaging?',
        ]}
        queryHandler={
          selectedRecord
            ? (text) => sendClinicRecordQuery(selectedRecord.event_id, CLINIC_NAME, text)
            : undefined
        }
      />
    </motion.div>
  );
}
