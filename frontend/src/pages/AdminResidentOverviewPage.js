import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Send, Sparkles } from 'lucide-react';
import { fetchAdminResidentAiChat, postAdminResidentAiChat } from '../api';

const BODY_MARKERS = [
  { id: 'head', label: 'Head', x: 52, y: 18 },
  { id: 'chest', label: 'Chest', x: 52, y: 48 },
  { id: 'abdomen', label: 'Abdomen', x: 52, y: 70 },
  { id: 'left_knee', label: 'Left knee', x: 42, y: 118 },
  { id: 'right_knee', label: 'Right knee', x: 62, y: 118 },
];

function Marker({ color, x, y, title, selected, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border shadow-sm transition ${
        selected ? 'scale-110' : 'hover:scale-105'
      }`}
      style={{
        left: `${x}%`,
        top: `${y}%`,
        width: selected ? 16 : 14,
        height: selected ? 16 : 14,
        background: color,
        borderColor: 'rgba(15, 23, 42, 0.18)',
      }}
      aria-label={title}
    />
  );
}

export default function AdminResidentOverviewPage({ resident }) {
  const residentId = resident?.id;
  const [selectedPart, setSelectedPart] = useState('chest');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [conversationId, setConversationId] = useState('');
  const [messages, setMessages] = useState([]);

  const selectedLabel = useMemo(() => {
    return BODY_MARKERS.find((m) => m.id === selectedPart)?.label || 'Body area';
  }, [selectedPart]);

  const load = useCallback(async () => {
    if (!residentId) return;
    setError('');
    try {
      const hist = await fetchAdminResidentAiChat(residentId);
      setConversationId(hist.conversation_id || '');
      setMessages(hist.messages || []);
    } catch (e) {
      setError(e.message || 'Failed to load');
    }
  }, [residentId]);

  useEffect(() => {
    load();
  }, [load]);

  const ask = async (e) => {
    e.preventDefault();
    if (!residentId) return;
    const q = question.trim();
    if (!q) return;
    setSending(true);
    setError('');
    try {
      const fullQ = `[${selectedLabel}] ${q}`;
      const res = await postAdminResidentAiChat(residentId, { conversation_id: conversationId, question: fullQ });
      const cid = res.conversation_id || conversationId;
      setConversationId(cid);
      setQuestion('');
      await load();
    } catch (err) {
      setError(err.message || 'AI request failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
      <section className="premium-card rounded-2xl p-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">Resident landing</h2>
        <p className="mt-1 text-sm text-slate-600">
          Click a marked area and ask: <span className="font-medium text-slate-800">what happened?</span> (mock body map → resident-scoped AI).
        </p>

        <div className="mt-4 rounded-2xl border border-slate-100 bg-white p-4">
          <div className="relative mx-auto w-[240px]">
            <img
              src="/homo_sapiens.male.svg"
              alt="Body map"
              className="block w-full select-none"
              draggable={false}
            />
            {/* Rose marker = “concern”, Blue marker = “ask here” */}
            {BODY_MARKERS.map((m, idx) => (
              <React.Fragment key={m.id}>
                <Marker
                  color="rgba(244, 63, 94, 0.92)"
                  x={m.x - 2}
                  y={m.y + (idx % 2 === 0 ? -0.5 : 0.5)}
                  title={`${m.label} (flag)`}
                  selected={false}
                  onClick={() => setSelectedPart(m.id)}
                />
                <Marker
                  color={m.id === selectedPart ? 'rgba(37, 99, 235, 0.95)' : 'rgba(147, 197, 253, 0.95)'}
                  x={m.x + 2}
                  y={m.y + (idx % 2 === 0 ? 0.5 : -0.5)}
                  title={`${m.label} (ask AI)`}
                  selected={m.id === selectedPart}
                  onClick={() => setSelectedPart(m.id)}
                />
              </React.Fragment>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">
              Selected: {selectedLabel}
            </span>
            <span className="rounded-full bg-rose-50 px-3 py-1 text-rose-800">Rose = flagged</span>
            <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-900">Blue = ask</span>
          </div>
        </div>

        <form onSubmit={ask} className="mt-4 space-y-2">
          <label className="text-sm font-medium text-slate-700">
            Ask about this area
            <input
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder='e.g. "What happened?" or "What changed recently?"'
            />
          </label>
          <button
            type="submit"
            disabled={sending || !question.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-blue-950 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-900 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Ask AI
          </button>
          {error && <p className="text-sm text-red-700">{error}</p>}
        </form>
      </section>

      <section className="premium-card rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-slate-900">Resident Q&A</h2>
          <div className="inline-flex items-center gap-2 text-xs text-slate-500">
            <Sparkles className="h-3.5 w-3.5" />
            Scoped to this resident
          </div>
        </div>
        <div className="mt-4 space-y-3">
          {messages.length === 0 ? (
            <p className="text-sm text-slate-500">
              No questions yet. Click a body marker and ask what happened.
            </p>
          ) : null}
          {messages.map((m, i) => (
            <div
              key={`${m.at || i}-${i}`}
              className={`rounded-2xl border px-4 py-3 text-sm ${
                m.role === 'assistant'
                  ? 'border-slate-100 bg-white'
                  : 'border-blue-100 bg-blue-50/40'
              }`}
            >
              <p className="m-0 whitespace-pre-wrap text-slate-900">{m.content}</p>
              {m.at ? <p className="mt-2 text-[11px] text-slate-500">{m.at}</p> : null}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

