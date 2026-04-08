import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { MapPin, MessageCircle } from 'lucide-react';
import { fetchLocations } from '../api';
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

export default function LocationsPage() {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);

  useEffect(() => {
    fetchLocations()
      .then(setLocations)
      .catch(() => setLocations([]))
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
          eyebrow="Care places"
          title="Where your care happened."
          description="Browse hospitals, clinics, portals, and imaging facilities that appear across your records so you can reconnect the care journey to the places behind it."
          meta={[
            `${locations.length} care place${locations.length === 1 ? '' : 's'}`,
            'Grouped from your records',
            'Helpful for retrieval and follow-up calls',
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
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {locations.map(({ name, events }, index) => (
              <motion.div
                key={name}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.06 }}
                whileHover={{ y: -4 }}
                className="premium-card rounded-[28px] overflow-hidden transition-all hover:-translate-y-0.5"
              >
                <div className="border-b border-slate-100 bg-white/65 p-5">
                  <div className="flex items-center gap-3">
                    <div className="rounded-2xl bg-emerald-100 p-2.5 text-emerald-700">
                      <MapPin className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900">{name}</h3>
                      <p className="text-sm text-slate-500">{events.length} visit(s)</p>
                    </div>
                  </div>
                </div>
                <ul className="p-4 space-y-2 max-h-48 overflow-y-auto">
                  {events.slice(0, 5).map((ev) => (
                    <li
                      key={ev.event_id}
                    className="flex items-center justify-between gap-2 rounded-2xl px-3 py-3 hover:bg-white/80"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-800 truncate">{ev.summary}</p>
                        <p className="text-xs text-slate-500">{formatDate(ev.date)}</p>
                      </div>
                      <button
                        onClick={() => {
                          setSelectedEvent(ev);
                          setChatOpen(true);
                        }}
                        className="rounded-full p-2 text-indigo-600 transition-colors hover:bg-indigo-100"
                        title="Chat"
                      >
                        <MessageCircle className="w-4 h-4" />
                      </button>
                    </li>
                  ))}
                </ul>
                {events.length > 5 && (
                  <p className="px-4 pb-3 text-xs text-slate-400">+{events.length - 5} more</p>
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
