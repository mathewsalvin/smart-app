import { useState, type ReactNode } from 'react';
import { Clock, PauseCircle } from 'lucide-react';
import { URGENT_THRESHOLD, type Status, type Ticket, type Tier } from '../../shared/types';
import { SLA_TONE_CLASS, STATUS_CLASS, TIER_CLASS, pretty, scoreClass, slaInfo, type SlaTicket } from '../util';

export function TierBadge({ tier }: { tier: Tier }) {
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${TIER_CLASS[tier]}`}>{pretty(tier)}</span>;
}

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_CLASS[status]}`}>
      {pretty(status)}
    </span>
  );
}

export function SlaPill({ ticket, now }: { ticket: SlaTicket; now: number }) {
  const { text, tone, title } = slaInfo(ticket, now);
  const Icon = tone === 'paused' ? PauseCircle : Clock;
  return (
    <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${SLA_TONE_CLASS[tone]}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {text}
    </span>
  );
}

/** Splits "Label: +N" into its parts so the math lines up. */
export function ScoreBreakdown({ reasons, score }: { reasons: string[]; score: number }) {
  const sum = reasons.reduce((n, r) => n + Number(r.slice(r.lastIndexOf(':') + 1).replace('+', '')), 0);
  return (
    <div className="text-xs">
      <ul className="space-y-1">
        {reasons.map((r) => {
          const i = r.lastIndexOf(':');
          return (
            <li key={r} className="flex justify-between gap-4">
              <span className="text-slate-600">{r.slice(0, i)}</span>
              <span className="font-mono font-semibold text-slate-900">{r.slice(i + 1).trim()}</span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 font-semibold">
        <span>Total{sum > 100 ? ' (capped at 100)' : ''}</span>
        <span className="font-mono">{score} / 100</span>
      </div>
    </div>
  );
}

/** Score badge; hover/focus previews the math, click pins it open. */
export function PriorityBadge({ ticket }: { ticket: Ticket }) {
  const [pinned, setPinned] = useState(false);
  return (
    <div className="group relative" onClick={(e) => e.stopPropagation()}>
      {ticket.priorityScore >= URGENT_THRESHOLD && (
        <span aria-hidden className="absolute inset-0 animate-ping rounded-lg bg-red-500 opacity-40 motion-reduce:animate-none" />
      )}
      <button
        type="button"
        aria-label={`Priority score ${ticket.priorityScore}. Show breakdown`}
        aria-expanded={pinned}
        onClick={() => setPinned((p) => !p)}
        onBlur={() => setPinned(false)}
        className={`relative h-9 w-11 rounded-lg text-sm font-bold tabular-nums shadow-sm ${scoreClass(ticket.priorityScore)}`}
      >
        {ticket.priorityScore}
      </button>
      <div
        role="tooltip"
        className={`absolute left-0 top-full z-30 mt-2 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-xl ${
          pinned ? 'block' : 'hidden group-hover:block group-focus-within:block'
        }`}
      >
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Why this score</p>
        <ScoreBreakdown reasons={ticket.priorityReasons} score={ticket.priorityScore} />
      </div>
    </div>
  );
}

/** Minimal inline renderer: **bold**, `code`, and [SUP-1234] ticket links. */
function Inline({ text, onTicket }: { text: string; onTicket?: (ref: string) => void }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\[SUP-\d+\]|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (/^\[SUP-\d+\]$/.test(p)) {
          const ref = p.slice(1, -1);
          return onTicket ? (
            <button key={i} type="button" onClick={() => onTicket(ref)}
              className="rounded bg-indigo-50 px-1 font-mono text-[0.9em] font-semibold text-indigo-700 hover:bg-indigo-100 hover:underline">
              {ref}
            </button>
          ) : <span key={i} className="font-mono font-semibold">{ref}</span>;
        }
        if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
        if (p.startsWith('`') && p.endsWith('`') && p.length > 2)
          return <code key={i} className="rounded bg-slate-100 px-1 font-mono text-[0.9em]">{p.slice(1, -1)}</code>;
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

/** Renders chat/answer text: bullet lines become lists, everything else paragraphs. */
export function RichText({ text, onTicket }: { text: string; onTicket?: (ref: string) => void }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    const items = bullets;
    blocks.push(
      <ul key={`ul${blocks.length}`} className="my-1 list-disc space-y-1 pl-5">
        {items.map((b, i) => <li key={i}><Inline text={b} onTicket={onTicket} /></li>)}
      </ul>,
    );
    bullets = [];
  };
  text.split('\n').forEach((line) => {
    if (/^\s*[-*] /.test(line)) { bullets.push(line.replace(/^\s*[-*] /, '')); return; }
    flush();
    if (line.trim()) blocks.push(<p key={`p${blocks.length}`} className="my-1"><Inline text={line} onTicket={onTicket} /></p>);
  });
  flush();
  return <>{blocks}</>;
}

export function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div role="alert" className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white shadow-xl">
      {message}
      <button onClick={onClose} className="text-slate-300 hover:text-white" aria-label="Dismiss">✕</button>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 sm:p-10" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl bg-white shadow-2xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
