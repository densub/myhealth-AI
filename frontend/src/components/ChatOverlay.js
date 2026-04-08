import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { MessageCircle, Send, X, ShieldCheck } from 'lucide-react';
import { sendEventQuery, sendGlobalChat, fetchConversation } from '../api';
import { useExperience } from '../context/ExperienceContext';

export default function ChatOverlay({ open, onClose, event, areaContext, queryHandler, titleOverride, subTitleOverride, starterPromptsOverride }) {
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const {
    workspaceId,
    patientId,
    viewerRole,
    globalConversationId,
    setGlobalConversationId,
  } = useExperience();

  useEffect(() => {
    if (!open) return;
    if (!event?.event_id && !areaContext) {
      if (globalConversationId) {
        fetchConversation(globalConversationId).then(({ messages: history }) => {
          if (history && history.length > 0) {
            setMessages(history.map((m) => ({ role: m.role, content: m.content })));
          } else {
            setMessages([]);
          }
        });
      } else {
        setMessages([]);
      }
    } else {
      setMessages([]);
    }
  }, [open, event?.event_id, areaContext, globalConversationId]);

  function fmtDate(dateStr) {
    if (!dateStr || dateStr === 'unknown') return '';
    if (dateStr.length === 8) {
      const y = dateStr.slice(0, 4), m = dateStr.slice(4, 6), d = dateStr.slice(6, 8);
      return new Date(`${y}-${m}-${d}`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    }
    return dateStr;
  }

  const title = event
    ? event.summary
    : areaContext
    ? `Chat: ${areaContext}`
    : 'Ask About Your Records';
  const resolvedTitle = titleOverride || title;
  const subTitle = event
    ? fmtDate(event.date)
    : areaContext
    ? 'Focused on records in this body area'
    : 'Grounded in your records, imaging, and prior concerns';
  const resolvedSubTitle = subTitleOverride || subTitle;
  const contextLabel = event ? 'This record' : areaContext ? 'This body area' : 'All records';
  const starterPrompts = starterPromptsOverride || (event
    ? [
        'What should I understand from this record?',
        'What follow-up questions should I ask my doctor?',
        'How does this connect to my other records?',
      ]
    : areaContext
    ? [
        `Summarize what my ${areaContext.toLowerCase()} records show.`,
        `Do my ${areaContext.toLowerCase()} records show anything recent?`,
        `What questions should I ask about my ${areaContext.toLowerCase()} symptoms?`,
      ]
    : [
        'What are the most important things in my recent records?',
        'Can you summarize my recent imaging in plain language?',
        'What follow-up questions should I bring to my next visit?',
      ]);

  const sendMessage = async () => {
    const text = inputMessage.trim();
    if (!text) return;

    const userMsg = { role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    setLoading(true);

    try {
      let answer;
      if (queryHandler) {
        answer = await queryHandler(text);
        setMessages((prev) => [...prev, { role: 'assistant', content: answer }]);
      } else if (event?.event_id) {
        answer = await sendEventQuery(event.event_id, text);
        setMessages((prev) => [...prev, { role: 'assistant', content: answer }]);
      } else {
        const prefix = areaContext ? `Context: I'm asking about my ${areaContext} records. ` : '';
        const result = await sendGlobalChat(prefix + text, globalConversationId, {
          workspaceId,
          patientId,
          viewerRole,
        });
        answer = result.answer;
        if (result.conversationId) {
          setGlobalConversationId(result.conversationId);
        }
        setMessages((prev) => [...prev, { role: 'assistant', content: answer }]);
      }
    } catch (err) {
      setMessages((prev) => [...prev, { role: 'assistant', content: 'Sorry, something went wrong. Please try again.' }]);
    }
    setLoading(false);
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/46 p-4 backdrop-blur-md"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95 }}
          transition={{ type: 'spring', damping: 25, stiffness: 300 }}
          className="premium-panel flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[34px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-slate-200/80 bg-white/76 p-6">
            <div>
              <h3 className="text-2xl font-semibold tracking-[-0.03em] text-slate-900">{resolvedTitle}</h3>
              {(resolvedSubTitle || event?.date) && (
                <p className="mt-1 text-sm text-slate-500">
                  {resolvedSubTitle || event?.date}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="border-b border-slate-200/80 bg-white/60 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="meta-chip">
                {contextLabel}
              </span>
              <span className="meta-chip">
                <ShieldCheck className="h-3.5 w-3.5" />
                Answers are grounded in your uploaded records
              </span>
              <span className="meta-chip">
                Informational only, not a diagnosis
              </span>
            </div>
          </div>

          <div className="min-h-[240px] flex-1 space-y-4 overflow-y-auto p-6">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                <MessageCircle className="mb-4 h-14 w-14 opacity-40" />
                <p className="text-center text-slate-500">Ask a question about your records, symptoms, imaging, or next-step questions.</p>
                <div className="mt-6 flex w-full max-w-2xl flex-wrap justify-center gap-2.5">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setInputMessage(prompt)}
                      className="rounded-full border border-slate-200 bg-white/88 px-3.5 py-2 text-xs font-medium text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-3xl px-4 py-3 ${
                      msg.role === 'user'
                        ? 'bg-slate-950 text-white shadow-[0_12px_28px_rgba(15,23,42,0.18)]'
                        : 'border border-slate-100 bg-white/92 text-slate-800 shadow-[0_8px_20px_rgba(15,23,42,0.05)]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap text-sm leading-6">{msg.content}</p>
                  </div>
                </motion.div>
              ))
            )}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-3xl border border-slate-100 bg-white/92 px-4 py-2 text-sm text-slate-500 shadow-[0_8px_20px_rgba(15,23,42,0.05)]">
                  Thinking...
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-slate-200/80 bg-white/76 p-5">
            <div className="flex gap-3">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
                placeholder="Ask a question..."
                className="flex-1 rounded-2xl border border-slate-200 bg-white/92 px-4 py-3 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-indigo-500"
                disabled={loading}
              />
              <button
                onClick={sendMessage}
                disabled={loading || !inputMessage.trim()}
                className="flex items-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              This assistant summarizes your records and can help you prepare questions for care visits. For severe or urgent symptoms, contact a clinician or emergency services.
            </p>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
