import type { Ticket, TicketFilter } from '../shared/types.js';

const HOUR = 3_600_000;

export function duration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export function slaText(t: Ticket, now = Date.now()): string {
  if (t.status === 'RESOLVED' || t.status === 'CLOSED') return 'closed';
  if (t.status === 'WAITING_ON_CUSTOMER') {
    const left = new Date(t.slaDeadline).getTime() - new Date(t.slaPausedAt ?? now).getTime();
    return left >= 0 ? `SLA paused (${duration(left)} left when paused)` : `SLA paused (already ${duration(-left)} overdue when paused)`;
  }
  const diff = new Date(t.slaDeadline).getTime() - now;
  return diff < 0 ? `OVERDUE by ${duration(-diff)}` : `${duration(diff)} left`;
}

const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const lower = (s: string) => s.toLowerCase().replace(/_/g, ' ');

export function ticketLine(t: Ticket, now = Date.now()): string {
  const parts = [
    t.severity,
    `score ${t.priorityScore}`,
    `${t.customerName} (${pretty(t.customerTier)})`,
    pretty(t.status),
    slaText(t, now),
    t.assigneeName ?? 'unassigned',
  ];
  if (t.status === 'WAITING_ON_CUSTOMER') {
    parts.push(`no activity for ${Math.round((now - new Date(t.updatedAt).getTime()) / HOUR)}h`);
  }
  return `- [${t.ticketNumber}] ${t.title} — ${parts.join(' · ')}`;
}

export function describeFilter(f: TicketFilter): string {
  const p: string[] = [];
  if (f.ticketNumber) p.push(`ticket = ${f.ticketNumber}`);
  if (f.search) p.push(`text contains "${f.search}"`);
  p.push(f.unresolvedOnly ? 'unresolved only' : 'all statuses');
  if (f.statuses?.length) p.push(`status in (${f.statuses.map(lower).join(', ')})`);
  if (f.severities?.length) p.push(`severity in (${f.severities.map(lower).join(', ')})`);
  if (f.categories?.length) p.push(`category in (${f.categories.map(lower).join(', ')})`);
  if (f.customerName) p.push(`customer = ${f.customerName}`);
  if (f.assigneeId) p.push(`assignee id = ${f.assigneeId}`);
  if (f.unassigned) p.push('unassigned');
  if (f.slaBreached) p.push('SLA breached (clock running)');
  if (f.slaAtRisk) p.push('SLA due within 6h');
  if (f.minPriority) p.push(`priority score >= ${f.minPriority}`);
  if (f.stale) p.push('waiting on customer > 48h');
  if (f.inCluster) p.push('part of an incident cluster');
  if (f.clusterTag) p.push(`cluster = ${f.clusterTag}`);
  return p.join(' AND ') + ' ORDER BY priority score DESC';
}

