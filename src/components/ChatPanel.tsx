import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Database, SendHorizontal, Sparkles, X } from 'lucide-react';
import type { ChatResponse } from '../../shared/types';
import { api } from '../api';
import { RichText } from './ui';

export const SUGGESTIONS = [
  'Which requests are urgent right now?',
  'What is still unresolved for Acme Global Corp?',
  'Which tickets have breached SLA?',
  'What is stuck waiting on a customer?',
];

export interface ChatMessage { role: 'user' | 'assistant'; content: string; meta?: ChatResponse }

function Provenance({ meta }: { meta: ChatResponse }) {
  const [open, setOpen] = useState(false);
  const ran = meta.filter !== null;
  return (
    <div className="mt-2 space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {ran ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">
            <Database className="h-3 w-3" /> Verified from live database • {meta.checked} ticket{meta.checked === 1 ? '' : 's'} checked
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">No database query run</span>
        )}
        <span className="inline-flex items-center gap-1 text-slate-400">
          <Sparkles className="h-3 w-3" /> {meta.mode === 'ai' ? 'AI with tool calls' : 'Built-in query parser'}
        </span>
      </div>
      {ran && (
        <div>
          <button onClick={() => setOpen(!open)} aria-expanded={open}
            className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-600 hover:bg-slate-50">
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Query Filter Used
          </button>
          {open && (
            <div className="mt-1.5 rounded-md bg-slate-900 p-2 font-mono text-[11px] leading-relaxed text-slate-100">
              <div className="text-emerald-300">{meta.filterDescription}</div>
              <pre className="mt-1 whitespace-pre-wrap text-slate-400">{JSON.stringify(meta.filter, null, 2)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChatPanel({ open, aiProvider, onClose, onTicket }: {
  open: boolean; aiProvider: string | null; onClose: () => void; onTicket: (ref: string) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages, busy]);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((m) => [...m, { role: 'user', content: message }]);
    setInput(''); setBusy(true);
    try {
      const res = await api.chat(message, history);
      setMessages((m) => [...m, { role: 'assistant', content: res.answer, meta: res }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', content: `Sorry, something went wrong: ${(e as Error).message}` }]);
    } finally { setBusy(false); }
  };

  return (
    <aside aria-label="AI support chat" aria-hidden={!open}
      className={`fixed bottom-0 right-0 top-[53px] z-30 flex w-full flex-col border-l border-slate-200 bg-white shadow-xl sm:w-[420px] ${open ? '' : 'hidden'}`}>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="font-semibold">Ask about your tickets</h2>
          <p className="text-xs text-slate-500">Answers come only from the live database.</p>
          <span className={`mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
            aiProvider ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-slate-100 text-slate-600 ring-slate-300'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${aiProvider ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            {aiProvider === 'anthropic' ? 'Claude AI (Live)' : aiProvider === 'openai' ? 'OpenAI (Live)' : 'Local Fallback Mode'}
          </span>
        </div>
        <button onClick={onClose} aria-label="Close chat" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        {messages.length === 0 && (
          <p className="rounded-lg bg-slate-50 p-3 text-slate-600">
            Ask in plain English. Ticket IDs in answers like <span className="font-mono font-semibold text-indigo-700">[SUP-1042]</span> are clickable.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : ''}>
            <div className={m.role === 'user' ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-3 py-2 text-white' : 'max-w-full'}>
              {m.role === 'user' ? m.content : (
                <>
                  <div className="rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-slate-900"><RichText text={m.content} onTicket={onTicket} /></div>
                  {m.meta && <Provenance meta={m.meta} />}
                </>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-slate-500" aria-live="polite">Checking the database…</p>}
        <div ref={endRef} />
      </div>

      <div className="border-t border-slate-200 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button key={s} disabled={busy} onClick={() => send(s)}
              className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50">{s}</button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} aria-label="Chat message"
            placeholder="Ask about tickets, customers, SLAs…" className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <button disabled={busy || !input.trim()} aria-label="Send" className="rounded-md bg-indigo-600 px-3 text-white disabled:opacity-40">
            <SendHorizontal className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
