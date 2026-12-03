import { CopyCheck } from 'lucide-react';
import type { DuplicateMatch } from '../../shared/types';
import { StatusPill, TierBadge } from './ui';

const LEVEL = {
  LIKELY: { label: 'Likely duplicate', cls: 'bg-red-100 text-red-800' },
  RELATED: { label: 'Possibly related', cls: 'bg-slate-100 text-slate-700' },
} as const;

/** Clickable list of similar tickets with the reason for each match. */
export function DuplicateList({ matches, onOpen }: { matches: DuplicateMatch[]; onOpen: (ref: string) => void }) {
  return (
    <ul className="divide-y divide-amber-100 rounded-md border border-amber-200 bg-white">
      {matches.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => onOpen(m.ticketNumber)}
            className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-amber-50">
            <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${LEVEL[m.level].cls}`}>
              {LEVEL[m.level].label} · {m.similarity}%
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-slate-500">{m.ticketNumber}</span>
                <StatusPill status={m.status} />
              </span>
              <span className="mt-0.5 block truncate text-sm font-medium text-slate-900">{m.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {m.customerName} <TierBadge tier={m.customerTier} />
                {m.sameCustomer && <span className="font-medium text-amber-700">same customer</span>}
                {m.sharedTerms.length > 0 && <span>shared: {m.sharedTerms.join(', ')}</span>}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function DuplicateHeading({ text }: { text: string }) {
  return <h3 className="mb-1.5 flex items-center gap-1.5 font-semibold text-amber-900"><CopyCheck className="h-4 w-4" /> {text}</h3>;
}
