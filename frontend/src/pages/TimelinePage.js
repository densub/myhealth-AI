import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Calendar, MessageCircle, ShieldCheck } from 'lucide-react';
import { fetchTimeline } from '../api';
import ChatOverlay from '../components/ChatOverlay';
import PageHeader from '../components/PageHeader';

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

export default function TimelinePage() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);

  useEffect(() => {
    fetchTimeline()
      .then(setEvents)
      .catch(() => setEvents([]))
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
          eyebrow="Longitudinal health story"
          title="Your health timeline, ordered with context."
          description="See the sequence of visits, imaging, and findings in one elegant stream so patterns, recency, and follow-up questions are easier to spot."
          meta={[
            `${events.length} health events`,
            'Chronological view',
            'Open any event to ask grounded questions',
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
        ) : (
          <div className="relative">
            <div className="absolute left-8 top-0 bottom-0 w-px bg-gradient-to-b from-indigo-200 via-slate-200 to-transparent rounded-full" />
            <div className="space-y-6">
              {events.map((event, index) => (
                <motion.div
                  key={event.event_id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="relative flex items-start group"
                >
                  <motion.div
                    whileHover={{ scale: 1.08 }}
                    className="relative z-10 flex items-center justify-center w-16 h-16 rounded-full border border-white/80 bg-white/90 shadow-[0_16px_36px_rgba(15,23,42,0.08)] transition-colors group-hover:border-indigo-200"
                  >
                    <Calendar className="w-6 h-6 text-indigo-700" />
                  </motion.div>
                  <motion.div
                    whileHover={{ y: -2 }}
                    onClick={() => {
                      setSelectedEvent(event);
                      setChatOpen(true);
                    }}
                    className="premium-card ml-8 flex-1 cursor-pointer rounded-[28px] p-6 transition-all duration-300 hover:-translate-y-0.5 hover:border-slate-200"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <span className="meta-chip">
                          {formatDate(event.date)}
                        </span>
                        {event.category && (
                          <span className="ml-2 meta-chip">
                            {event.category}
                          </span>
                        )}
                        <h3 className="mt-3 text-xl font-semibold tracking-[-0.03em] text-slate-900 transition-colors group-hover:text-indigo-700">
                          {event.summary}
                        </h3>
                        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                          <span>{event.doctor || 'Care team member'}</span>
                          <span>•</span>
                          <span>{event.location || 'Care setting'}</span>
                        </div>
                        <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Ask about this record
                        </div>
                      </div>
                      <MessageCircle className="w-5 h-5 text-slate-400 group-hover:text-indigo-600 flex-shrink-0" />
                    </div>
                  </motion.div>
                </motion.div>
              ))}
            </div>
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
