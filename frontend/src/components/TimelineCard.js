import React from 'react';

export default function TimelineCard({ event }) {
  if (!event) return null;
  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="font-medium text-slate-700">{event.date || '—'}</span>
        {event.category ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            {event.category}
          </span>
        ) : null}
      </div>
      <p className="mt-2 text-sm leading-relaxed text-slate-800">{event.summary}</p>
    </article>
  );
}
