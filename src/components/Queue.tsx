import type { ReactNode } from 'react';
import { Flag, Hand, Search, X } from 'lucide-react';
import { SEVERITIES, STATUSES, type Customer, type Ticket, type User } from '../../shared/types';
import { SEVERITY_CLASS, STATUS_CLASS, money, pretty } from '../util';
import { PriorityBadge, SlaPill, TierBadge } from './ui';

export interface Filters {
  search: string; unresolved: boolean; status: string; severity: string; customerId: string; cluster: string;
}
export const DEFAULT_FILTERS: Filters = { search: '', unresolved: true, status: '', severity: '', customerId: '', cluster: '' };

interface ViewOption { id: string; label: string }

const selectCls = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm';

export function FilterBar(props: {
  filters: Filters; onChange: (f: Filters) => void; customers: Customer[];
  views: ViewOption[]; view: string; onView: (v: string) => void; clusterLabel?: string;
  extra?: ReactNode;
}) {
  const { filters: f, onChange, customers, views, view, onView } = props;
  const set = (patch: Partial<Filters>) => onChange({ ...f, ...patch });
  return (
    <div className="space-y-3">
      <div role="tablist" className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-1">
        {views.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} onClick={() => onView(v.id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === v.id ? 'bg-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
            {v.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input value={f.search} onChange={(e) => set({ search: e.target.value })} placeholder="Search tickets, customers…"
            aria-label="Search tickets" className="w-64 rounded-md border border-slate-300 py-1.5 pl-8 pr-2 text-sm" />
        </div>
        <label className="flex items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm">
          <input type="checkbox" checked={f.unresolved} onChange={(e) => set({ unresolved: e.target.checked })} />
          Unresolved only
        </label>
        <select aria-label="Filter by status" className={selectCls} value={f.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
        </select>
        <select aria-label="Filter by severity" className={selectCls} value={f.severity} onChange={(e) => set({ severity: e.target.value })}>
          <option value="">All severities</option>
          {SEVERITIES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
        </select>
        <select aria-label="Filter by customer" className={selectCls} value={f.customerId} onChange={(e) => set({ customerId: e.target.value })}>
          <option value="">All customers</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {f.cluster && (
          <button onClick={() => set({ cluster: '' })} className="flex items-center gap-1 rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-800">
            Cluster: {props.clusterLabel ?? f.cluster} <X className="h-3.5 w-3.5" />
          </button>
        )}
        {props.extra && <div className="ml-auto">{props.extra}</div>}
      </div>
    </div>
  );
}

interface RowProps {
  ticket: Ticket; now: number; me: User; nextBestId?: number;
  onOpen: (id: number) => void;
  onStatus: (t: Ticket, s: string) => void;
  onClaim: (t: Ticket) => void;
  onEscalate: (t: Ticket) => void;
}

function Row({ ticket: t, now, me, nextBestId, onOpen, onStatus, onClaim, onEscalate }: RowProps) {
  const closed = t.status === 'RESOLVED' || t.status === 'CLOSED';
  const mine = t.assigneeId === me.id;
  return (
    <li className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 hover:bg-slate-50 md:flex-nowrap"
      onClick={() => onOpen(t.id)}>
      <PriorityBadge ticket={t} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-slate-500">{t.ticketNumber}</span>
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${SEVERITY_CLASS[t.severity]}`}>{pretty(t.severity)}</span>
          <span className="text-xs text-slate-500">{pretty(t.category)}</span>
          {t.id === nextBestId && <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">Next best ticket</span>}
          {t.clusterTag && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700">Incident</span>}
        </div>
        <button className="mt-0.5 block max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:text-indigo-700"
          onClick={(e) => { e.stopPropagation(); onOpen(t.id); }}>
          {t.title}
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span>{t.customerName}</span> <TierBadge tier={t.customerTier} />
          <span className="text-slate-500">ARR {money(t.customerArr)}</span>
          <span className="text-slate-300">•</span>
          <span>{t.assigneeName ?? <em className="text-amber-700">Unassigned</em>}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
        <SlaPill ticket={t} now={now} />
        <select value={t.status} onChange={(e) => onStatus(t, e.target.value)} aria-label={`Status for ${t.ticketNumber}`}
          className={`rounded-full border-0 py-1 pl-2 pr-6 text-xs font-medium ring-1 ring-inset ${STATUS_CLASS[t.status]}`}>
          {STATUSES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
        </select>
        <button disabled={closed || mine} onClick={() => onClaim(t)}
          className="flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-xs font-medium hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40">
          <Hand className="h-3.5 w-3.5" /> {mine ? 'Yours' : 'Claim'}
        </button>
        <button disabled={closed || t.status === 'ESCALATED'} onClick={() => onEscalate(t)}
          className="flex items-center gap-1 rounded-md border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40">
          <Flag className="h-3.5 w-3.5" /> Escalate
        </button>
      </div>
    </li>
  );
}

export function TicketQueue(props: { tickets: Ticket[]; loading: boolean; error: string } & Omit<RowProps, 'ticket'>) {
  const { tickets, loading, error, ...rest } = props;
  return (
    <section aria-label="Smart triage queue" className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="font-semibold">What to handle first</h2>
          <p className="text-xs text-slate-500">Sorted by priority score. Hover or click a score to see how it was calculated.</p>
        </div>
        <span className="text-sm text-slate-500">{loading ? 'Loading…' : `${tickets.length} ticket${tickets.length === 1 ? '' : 's'}`}</span>
      </div>
      {error ? (
        <p className="p-8 text-center text-sm text-red-600">{error}</p>
      ) : !loading && tickets.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">No tickets match these filters.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {tickets.map((t) => <Row key={t.id} ticket={t} {...rest} />)}
        </ul>
      )}
    </section>
  );
}
