import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Scan, Download, FileQuestion, MessageCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { fetchImaging, getImagingDownloadUrl } from '../api';
import ChatOverlay from '../components/ChatOverlay';
import PageHeader from '../components/PageHeader';

const OBTAIN_IMAGES_CONTENT = (
  <div className="text-left space-y-3 text-slate-600 text-sm">
    <p className="font-medium text-slate-700">How to obtain your imaging studies:</p>
    <ol className="list-decimal list-inside space-y-2">
      <li>
        <strong>Contact the facility</strong> where the imaging was performed (e.g. hospital radiology department or imaging center). Have your study date and type ready.
      </li>
      <li>
        <strong>Request a copy</strong> of your images. You can ask for a CD/DVD, USB, or access via a patient portal or secure link. Many facilities use cloud sharing (e.g. Pacsbin, LifeImage).
      </li>
      <li>
        <strong>Sign a release form</strong> if required. Medical records and imaging are protected; the facility will need your authorization to release copies.
      </li>
      <li>
        <strong>Allow 5–10 business days</strong> for processing. For older studies, retrieval may take longer.
      </li>
      <li>
        <strong>Bring ID</strong> when picking up in person, or use the facility’s patient portal to download if they offer online access.
      </li>
    </ol>
    <p className="pt-2 border-t border-slate-200 text-slate-500">
      Once you have the image files (e.g. DICOM, JPEG, PNG), you can place them in your <code className="bg-slate-100 px-1 rounded">records</code> folder with the same base name as the related report to enable download here.
    </p>
  </div>
);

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

export default function ImagingPage() {
  const [studies, setStudies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [expandedObtain, setExpandedObtain] = useState(null);

  useEffect(() => {
    fetchImaging()
      .then(setStudies)
      .catch(() => setStudies([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4 }}
      >
        <PageHeader
          eyebrow="Imaging intelligence"
          title="Every scan, report, and retrieval path in one place."
          description="Review imaging studies with clearer context, download the files you already have, or follow guided steps to request missing image sets from the facility."
          meta={[
            `${studies.length} imaging study${studies.length === 1 ? '' : 'ies'}`,
            'Reports and downloads together',
            'Built for second opinions and follow-up visits',
          ]}
        />

        {loading ? (
          <div className="flex justify-center py-24">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
              className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full"
            />
          </div>
        ) : studies.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="premium-card rounded-[28px] border-2 border-dashed border-slate-200 py-16 px-6 text-center"
          >
            <Scan className="w-14 h-14 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-600 font-medium">No imaging studies found</p>
            <p className="text-sm text-slate-500 mt-1">
              Imaging records (CT, MRI, X-Ray, etc.) will appear here when present in your health records.
            </p>
          </motion.div>
        ) : (
          <div className="space-y-6">
            {studies.map((study, index) => (
              <motion.div
                key={study.event_id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.05 }}
                className="premium-card rounded-[28px] overflow-hidden transition-all hover:-translate-y-0.5"
              >
                <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="p-3 rounded-2xl bg-sky-100 text-sky-700 flex-shrink-0">
                      <Scan className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="meta-chip">
                          {study.imaging_type}
                        </span>
                        <span className="text-sm text-slate-500">{formatDate(study.date)}</span>
                        {study.location && (
                          <span className="text-sm text-slate-500">• {study.location}</span>
                        )}
                      </div>
                      <h3 className="mt-2 text-xl font-semibold tracking-[-0.03em] text-slate-900">{study.summary}</h3>
                      <p className="mt-2 text-sm text-slate-500">
                        {study.doctor || 'Care team'} {study.location ? `• ${study.location}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:flex-shrink-0">
                    {study.has_image ? (
                      <a
                        href={getImagingDownloadUrl(study.event_id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-2xl bg-slate-950 px-4 py-2.5 font-medium text-white transition-colors hover:bg-slate-800"
                      >
                        <Download className="w-4 h-4" />
                        Download image
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setExpandedObtain(expandedObtain === study.event_id ? null : study.event_id)}
                        className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/80 px-4 py-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      >
                        <FileQuestion className="w-4 h-4" />
                        How to obtain images
                        {expandedObtain === study.event_id ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setSelectedEvent(study);
                        setChatOpen(true);
                      }}
                      className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/80 px-4 py-2.5 font-medium text-slate-700 transition-colors hover:bg-slate-50"
                      title="Chat about this study"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Chat
                    </button>
                  </div>
                </div>
                {!study.has_image && expandedObtain === study.event_id && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="border-t border-slate-100 bg-slate-50/70"
                  >
                    <div className="p-6">
                      {OBTAIN_IMAGES_CONTENT}
                    </div>
                  </motion.div>
                )}
              </motion.div>
            ))}
          </div>
        )}
      </motion.div>

      <ChatOverlay
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        event={selectedEvent}
      />
    </>
  );
}
