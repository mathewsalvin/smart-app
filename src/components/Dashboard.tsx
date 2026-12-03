import { AlertOctagon, AlertTriangle, CheckCircle2, Flag, Hourglass, Inbox } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Cluster, Stats } from '../../shared/types';

type BulkAction = 'ESCALATE' | 'RESOLVE';
const DEFAULT_NOTE: Record<BulkAction, (label: string) => string> = {
  ESCALATE: (label) => `Escalating as one incident (${label}); shared root cause under investigation by engineering.`,
  RESOLVE: (label) => `${label}: root cause identified and fixed; service restored and verified.`,
};

export function ClusterBanner({ clusters, activeTag, onFilter, canResolve, onAction }: {
  clusters: Cluster[]; activeTag: string; onFilter: (tag: string) => void;
  canResolve: boolean; onAction: (c: Cluster, action: BulkAction, note: string) => Promise<void>;
}) {
  const [pending, setPending] = useState<{ tag: string; action: BulkAction } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!clusters.length) return null;

  const open = (c: Cluster, action: BulkAction) => { setPending({ tag: c.tag, action }); setNote(DEFAULT_NOTE[action](c.label)); };
  const confirm = async (c: Cluster) => {
    if (!pending || !note.trim()) return;
    setBusy(true);
    try { await onAction(c, pending.action, note.trim()); setPending(null); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2">
      {clusters.map((c) => {
        const mine = pending?.tag === c.tag ? pending : null;
        return (
          <div key={c.tag} role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-900">
            <div className="flex flex-wrap items-center gap-3">
              <AlertOctagon className="h-5 w-5 shrink-0 text-red-600" />
              <p className="min-w-[16rem] flex-1">
                <strong>Incident Cluster Detected:</strong> {c.tierSummary} reporting {c.label}
                <span className="ml-1 text-red-700/80">({c.ticketNumbers.join(', ')})</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {activeTag === c.tag ? (
                  <button onClick={() => onFilter('')} className="rounded-md border border-red-300 bg-white px-3 py-1 font-semibold hover:bg-red-100">Clear filter</button>
                ) : (
                  <button onClick={() => onFilter(c.tag)} className="rounded-md border border-red-300 bg-white px-3 py-1 font-semibold hover:bg-red-100">Filter Cluster</button>
                )}
                <button onClick={() => open(c, 'ESCALATE')} className="flex items-center gap-1 rounded-md bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700">
                  <Flag className="h-3.5 w-3.5" /> Escalate All
                </button>
                {canResolve && (
                  <button onClick={() => open(c, 'RESOLVE')} className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Resolve All
                  </button>
                )}
              </div>
            </div>
            {mine && (
              <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void confirm(c); }}>
                <label className="flex-1 min-w-[16rem]">
                  <span className="sr-only">Root-cause note</span>
                  <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
                    placeholder="One-line root cause (added to every ticket's history)"
                    className="w-full rounded-md border border-red-300 bg-white px-3 py-1.5 text-slate-900" />
                </label>
                <button disabled={busy || !note.trim()}
                  className={`rounded-md px-3 py-1.5 font-semibold text-white disabled:opacity-50 ${mine.action === 'RESOLVE' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-700 hover:bg-red-800'}`}>
                  {busy ? 'Applying…' : `${mine.action === 'RESOLVE' ? 'Resolve' : 'Escalate'} ${c.ticketCount} tickets`}
                </button>
                <button type="button" onClick={() => setPending(null)} className="rounded-md border border-red-300 bg-white px-3 py-1.5 font-medium hover:bg-red-100">Cancel</button>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Card({ icon, label, value, tone }: { icon: ReactNode; label: string; value: number | string; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <span className={`grid h-10 w-10 place-items-center rounded-lg ${tone}`}>{icon}</span>
      <div>
        <div className="text-2xl font-bold tabular-nums leading-none">{value}</div>
        <div className="mt-1 text-xs font-medium text-slate-500">{label}</div>
      </div>
    </div>
  );
}

export function KpiStrip({ stats }: { stats: Stats | null }) {
  const v = (n?: number) => (stats ? n! : '–');
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Card icon={<AlertOctagon className="h-5 w-5" />} label="Urgent (Score ≥ 75)" value={v(stats?.urgent)} tone="bg-red-100 text-red-700" />
      <Card icon={<AlertTriangle className="h-5 w-5" />} label="SLA Breached / At Risk (<6h)" value={v(stats?.slaRisk)} tone="bg-amber-100 text-amber-700" />
      <Card icon={<Inbox className="h-5 w-5" />} label="Total Unresolved" value={v(stats?.unresolved)} tone="bg-indigo-100 text-indigo-700" />
      <Card icon={<Hourglass className="h-5 w-5" />} label="Stale (>48h Waiting)" value={v(stats?.stale)} tone="bg-slate-200 text-slate-700" />
    </div>
  );
}
