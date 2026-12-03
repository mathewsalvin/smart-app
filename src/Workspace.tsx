import { useCallback, useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import type { Cluster, Customer, Stats, Ticket, User } from '../shared/types';
import { api } from './api';
import Navbar from './components/Navbar';
import { ClusterBanner, KpiStrip } from './components/Dashboard';
import { DEFAULT_FILTERS, FilterBar, TicketQueue, type Filters } from './components/Queue';
import TicketDrawer from './components/TicketDrawer';
import NewRequestModal from './components/NewRequestModal';
import DesignModal from './components/DesignModal';
import ChatPanel from './components/ChatPanel';
import { Toast } from './components/ui';

const VIEWS = {
  AGENT: [
    { id: 'mine', label: 'My Assigned & Unclaimed Urgent' },
    { id: 'all', label: 'All Tickets' },
  ],
  TEAM_LEAD: [
    { id: 'all', label: 'All Team Tickets & SLA Breaches' },
    { id: 'breaches', label: 'SLA Breaches Only' },
  ],
} as const;

const REFRESH_MS = 30_000;

export default function Workspace({ me, onSignOut }: { me: User; onSignOut: () => void }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [aiProvider, setAiProvider] = useState<string | null>(null);
  const [view, setView] = useState<string>(VIEWS[me.role][0].id);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [version, setVersion] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [openTicket, setOpenTicket] = useState<string | number | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showDesign, setShowDesign] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    api.bootstrap().then((b) => { setCustomers(b.customers); setAiProvider(b.aiProvider); })
      .catch((e) => setError(`Cannot reach the API: ${e.message}`));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(filters.search), 250);
    return () => clearTimeout(t);
  }, [filters.search]);

  // Live clock for SLA countdowns + background refresh (scores depend on time).
  useEffect(() => {
    const refresh = setInterval(() => { setNow(Date.now()); setVersion((v) => v + 1); }, REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => { clearInterval(refresh); clearInterval(tick); };
  }, []);

  useEffect(() => {
    let live = true;
    api.tickets({ ...filters, search: debouncedSearch, view })
      .then((t) => { if (live) { setTickets(t); setError(''); setLoading(false); } })
      .catch((e) => { if (live) { setError(e.message); setLoading(false); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, debouncedSearch, filters.unresolved, filters.status, filters.severity, filters.customerId, filters.cluster, version]);

  useEffect(() => {
    let live = true;
    Promise.all([api.stats(), api.clusters()]).then(([s, c]) => { if (live) { setStats(s); setClusters(c); } }).catch(() => {});
    return () => { live = false; };
  }, [version]);

  const refresh = useCallback(() => { setNow(Date.now()); setVersion((v) => v + 1); }, []);
  const fail = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000 + toast.length * 40);
    return () => clearTimeout(t);
  }, [toast]);

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); refresh(); } catch (e) { fail((e as Error).message); }
  };

  const autoAssign = async () => {
    setAssigning(true);
    try {
      const r = await api.autoAssign();
      setToast(r.assigned.length
        ? `Auto-assigned ${r.assigned.length} ticket${r.assigned.length === 1 ? '' : 's'}: ${r.summary.map((s) => `${s.agentName} ×${s.count}`).join(', ')}`
        : 'No unassigned tickets to assign.');
      refresh();
    } catch (e) { fail((e as Error).message); } finally { setAssigning(false); }
  };

  const clusterAction = async (c: Cluster, action: 'ESCALATE' | 'RESOLVE', note: string) => {
    try {
      const r = await api.clusterAction(c.tag, action, note);
      setToast(`${action === 'ESCALATE' ? 'Escalated' : 'Resolved'} ${r.affected} ticket${r.affected === 1 ? '' : 's'} in "${c.label}"`);
      if (filters.cluster === c.tag) setFilters({ ...filters, cluster: '' });
      refresh();
    } catch (e) { fail((e as Error).message); throw e; }
  };

  const activeCluster = clusters.find((c) => c.tag === filters.cluster);
  const unassigned = stats?.unassigned ?? 0;
  const lead = me.role === 'TEAM_LEAD';
  const nextBestId = view === 'mine'
    ? tickets.find((t) => t.status !== 'RESOLVED' && t.status !== 'CLOSED')?.id
    : undefined;

  return (
    <div className="min-h-screen">
      <Navbar user={me} onSignOut={onSignOut} onNew={() => setShowNew(true)}
        onDesign={() => setShowDesign(true)} onChat={() => setChatOpen((o) => !o)} chatOpen={chatOpen} aiProvider={aiProvider} />

      <main className={`mx-auto max-w-screen-xl space-y-4 px-4 py-5 ${chatOpen ? 'lg:mr-[420px] lg:max-w-none' : ''}`}>
        <ClusterBanner clusters={clusters} activeTag={filters.cluster} canResolve={lead} onAction={clusterAction}
          onFilter={(tag) => setFilters({ ...filters, cluster: tag, unresolved: true, status: '' })} />
        <KpiStrip stats={stats} />
        <FilterBar filters={filters} onChange={setFilters} customers={customers} views={[...VIEWS[me.role]]}
          view={view} onView={setView} clusterLabel={activeCluster?.label}
          extra={lead && (
            <button onClick={autoAssign} disabled={assigning || unassigned === 0}
              title="Give each unassigned ticket to the support agent with the lowest active workload"
              className="flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50">
              <Scale className="h-4 w-4" /> {assigning ? 'Assigning…' : 'Smart Auto-Assign'}
              <span className="rounded-full bg-indigo-600 px-1.5 text-xs text-white">{unassigned}</span>
            </button>
          )} />
        <TicketQueue nextBestId={nextBestId} tickets={tickets} loading={loading} error={error} now={now} me={me}
          onOpen={setOpenTicket}
          onStatus={(t, s) => run(() => api.setStatus(t.id, s as Ticket['status']))}
          onClaim={(t) => run(() => api.claim(t.id))}
          onEscalate={(t) => run(() => api.escalate(t.id))} />
      </main>

      <ChatPanel open={chatOpen} aiProvider={aiProvider} onClose={() => setChatOpen(false)} onTicket={setOpenTicket} />

      {openTicket !== null && (
        <TicketDrawer ticketRef={openTicket} me={me} now={now} version={version} offsetRight={chatOpen}
          onClose={() => setOpenTicket(null)} onOpenTicket={setOpenTicket} onChanged={refresh} onError={fail} />
      )}
      {showNew && (
        <NewRequestModal customers={customers} onClose={() => setShowNew(false)} onOpenTicket={setOpenTicket}
          onCreated={(t) => { setShowNew(false); refresh(); setOpenTicket(t.id); }} />
      )}
      {showDesign && <DesignModal onClose={() => setShowDesign(false)} />}
      {toast && <Toast message={toast} onClose={() => setToast('')} />}
    </div>
  );
}
