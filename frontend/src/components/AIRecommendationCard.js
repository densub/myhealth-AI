import React, { useState } from 'react';
import { Sparkles, X } from 'lucide-react';

export default function AIRecommendationCard({ summary }) {
  const [dismissed, setDismissed] = useState(false);
  if (!summary || dismissed) return null;
  return (
    <div className="relative rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 to-white p-4 shadow-sm">
      <button
        type="button"
        aria-label="Dismiss summary"
        className="absolute right-3 top-3 rounded-full p-1 text-slate-400 hover:bg-white/80 hover:text-slate-700"
        onClick={() => setDismissed(true)}
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex items-start gap-3 pr-8">
        <span className="mt-0.5 inline-flex rounded-xl bg-blue-950 p-2 text-white shadow-md">
          <Sparkles className="h-4 w-4" />
        </span>
        <div>
          <h3 className="font-display text-sm font-semibold text-blue-950">Today&apos;s summary</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{summary}</p>
        </div>
      </div>
    </div>
  );
}
