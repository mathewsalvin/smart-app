import { useEffect, useState } from 'react';
import { Check, Copy, Flag, Hand, Lightbulb, Scale, Send, X } from 'lucide-react';
import { STATUSES, type DuplicateMatch, type TicketDetail, type User } from '../../shared/types';
import { api } from '../api';
import { SEVERITY_CLASS, STATUS_CLASS, pretty, timeAgo } from '../util';
import { money } from '../util';
import { DuplicateHeading, DuplicateList } from './Duplicates';
import { ScoreBreakdown, SlaPill, TierBadge } from './ui';

interface Props {
  ticketRef: string | number;
  me: User;
  now: number;
  version: number;
  offsetRight: boolean;
  onClose: () => void;
  onOpenTicket: (ref: string) => void;
  onChanged: () => void;
  onError: (msg: string) => void;
}

const ACTION_DOT: Record<string, string> = {
  CREATED: 'bg-emerald-500', STATUS_CHANGED: 'bg-indigo-500', ESCALATED: 'bg-red-500',
  ASSIGNED: 'bg-sky-500', NOTE_ADDED: 'bg-amber-500',
};

export default function TicketDrawer({ ticketRef, me, now, version, offsetRight, onClose, onOpenTicket, onChanged, onError }: Props) {
  const [t, setT] = useState<TicketDetail | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dups, setDups] = useState<DuplicateMatch[]>([]);

  useEffect(() => {
    let live = true;
    api.ticket(ticketRef).then((d) => live && setT(d)).catch((e) => { if (live) { onError(e.message); onClose(); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketRef, version]);

  useEffect(() => {
    let live = true;
    setDups([]);
    api.ticketDuplicates(ticketRef).then((d) => live && setDups(d)).catch(() => {});
    return () => { live = false; };
  }, [ticketRef, version]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); onChanged(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };

  const closed = t?.status === 'RESOLVED' || t?.status === 'CLOSED';

  return (
    <div className={`fixed inset-y-0 left-0 z-[55] ${offsetRight ? 'right-0 lg:right-[420px]' : 'right-0'}`}>
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <aside role="dialog" aria-label="Ticket details" className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col bg-white shadow-2xl">
        {!t ? (
          <div className="p-8 text-sm text-slate-500">Loading ticket…</div>
        ) : (
          <>
            <div className="flex items-start gap-3 border-b border-slate-200 p-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-500">{t.ticketNumber}</span>
                  <span className={`rounded px-1.5 py-0.5 font-semibold ${SEVERITY_CLASS[t.severity]}`}>{pretty(t.severity)}</span>
                  <span className="text-slate-500">{pretty(t.category)}</span>
                  <SlaPill ticket={t} now={now} />
                </div>
                <h2 className="mt-1 text-lg font-semibold leading-snug">{t.title}</h2>
              </div>
              <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
              <section className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3">
                <div>
                  <div className="text-xs text-slate-500">Customer</div>
                  <div className="font-medium">{t.customerName}</div>
                  <div className="mt-1 flex items-center gap-2"><TierBadge tier={t.customerTier} />
                    <span className="text-xs text-slate-500">ARR {money(t.customerArr)}</span>
                    <span className="text-xs text-slate-500">{t.otherOpenForCustomer} other open ticket{t.otherOpenForCustomer === 1 ? '' : 's'}</span></div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Assignee</div>
                  <div className="font-medium">{t.assigneeName ?? 'Unassigned'}</div>
                  <div className="mt-1 text-xs text-slate-500">Opened {timeAgo(t.createdAt, now)}</div>
                </div>
              </section>

              <section>
                <h3 className="mb-1 font-semibold">Description</h3>
                <p className="whitespace-pre-wrap text-slate-700">{t.description}</p>
              </section>

              {dups.length > 0 && (
                <section className="rounded-lg border border-amber-300 bg-amber-50 p-3">
                  <DuplicateHeading text="Possible duplicates" />
                  <p className="mb-2 text-xs text-amber-900">Similar tickets found. Check whether this has already been reported or resolved.</p>
                  <DuplicateList matches={dups} onOpen={onOpenTicket} />
                </section>
              )}

              <section className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3">
                <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-indigo-900"><Lightbulb className="h-4 w-4" /> Recommended next action</h3>
                <p className="text-indigo-950">{t.recommendation.nextAction}</p>
                <div className="mt-3 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-indigo-800">Draft reply</h4>
                  <button className="flex items-center gap-1 rounded border border-indigo-300 bg-white px-2 py-0.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                    onClick={() => { void navigator.clipboard?.writeText(t.recommendation.draftReply); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />} {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="mt-1 whitespace-pre-wrap rounded border border-indigo-100 bg-white p-2 font-sans text-[13px] text-slate-800">{t.recommendation.draftReply}</pre>
              </section>

              <section>
                <h3 className="mb-2 font-semibold">Priority breakdown</h3>
                <div className="rounded-lg border border-slate-200 p-3"><ScoreBreakdown reasons={t.priorityReasons} score={t.priorityScore} /></div>
              </section>

              <section className="space-y-3">
                <h3 className="font-semibold">Workflow</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label="Ticket status" disabled={busy} value={t.status}
                    onChange={(e) => act(() => api.setStatus(t.id, e.target.value as typeof t.status))}
                    className={`rounded-full border-0 py-1.5 pl-3 pr-8 text-sm font-medium ring-1 ring-inset ${STATUS_CLASS[t.status]}`}>
                    {STATUSES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
                  </select>
                  <button disabled={busy || closed || t.assigneeId === me.id} onClick={() => act(() => api.claim(t.id))}
                    className="flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-40">
                    <Hand className="h-4 w-4" /> {t.assigneeId === me.id ? 'Claimed by you' : 'Claim'}
                  </button>
                  {me.role === 'TEAM_LEAD' && t.assigneeId === null && !closed && (
                    <button disabled={busy} onClick={() => act(() => api.autoAssign(t.id))}
                      title="Assign to the support agent with the lowest active workload"
                      className="flex items-center gap-1 rounded-md border border-indigo-300 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-40">
                      <Scale className="h-4 w-4" /> Auto-assign
                    </button>
                  )}
                  <button disabled={busy || closed || t.status === 'ESCALATED'} onClick={() => act(() => api.escalate(t.id))}
                    className="flex items-center gap-1 rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40">
                    <Flag className="h-4 w-4" /> Escalate
                  </button>
                </div>
                <form className="flex gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  if (!note.trim()) return;
                  void act(async () => { await api.addNote(t.id, note.trim()); setNote(''); });
                }}>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note…" maxLength={2000}
                    aria-label="Internal note" className="flex-1 rounded-md border border-slate-300 px-3 py-1.5" />
                  <button disabled={busy || !note.trim()} className="flex items-center gap-1 rounded-md bg-slate-900 px-3 py-1.5 font-medium text-white disabled:opacity-40">
                    <Send className="h-4 w-4" /> Add
                  </button>
                </form>
              </section>

              <section>
                <h3 className="mb-2 font-semibold">Activity</h3>
                <ol className="relative space-y-4 border-l border-slate-200 pl-5">
                  {t.activities.map((a) => (
                    <li key={a.id} className="relative">
                      <span className={`absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${ACTION_DOT[a.action]}`} />
                      <div className="text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{a.actorName}</span> · {pretty(a.action)} · {timeAgo(a.createdAt, now)}
                      </div>
                      <p className="text-slate-800">{a.note}</p>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
