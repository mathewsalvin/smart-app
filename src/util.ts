import type { Severity, Status, Tier, Ticket } from '../shared/types';

export const pretty = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export function duration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export type SlaTone = 'overdue' | 'critical' | 'warning' | 'ok' | 'none' | 'paused';
export type SlaTicket = Pick<Ticket, 'slaDeadline' | 'status'> & { slaPausedAt?: string | null };

/** While waiting on the customer the clock is stopped, so show what was left when it paused. */
export function slaInfo(t: SlaTicket, now: number): { text: string; tone: SlaTone; title?: string } {
  if (t.status === 'RESOLVED' || t.status === 'CLOSED') return { text: 'Closed', tone: 'none' };
  if (t.status === 'WAITING_ON_CUSTOMER') {
    const left = new Date(t.slaDeadline).getTime() - new Date(t.slaPausedAt ?? now).getTime();
    return {
      text: 'SLA Paused',
      tone: 'paused',
      title: left >= 0
        ? `Waiting on customer. ${duration(left)} was left when the clock paused; it resumes when the ticket is reopened.`
        : `Waiting on customer. The SLA was already ${duration(-left)} overdue when the clock paused.`,
    };
  }
  const diff = new Date(t.slaDeadline).getTime() - now;
  if (diff < 0) return { text: `OVERDUE by ${duration(-diff)}`, tone: 'overdue' };
  const text = `${duration(diff)} left`;
  if (diff < 2 * 3_600_000) return { text, tone: 'critical' };
  if (diff < 6 * 3_600_000) return { text, tone: 'warning' };
  return { text, tone: 'ok' };
}

export const SLA_TONE_CLASS: Record<SlaTone, string> = {
  overdue: 'text-red-700 bg-red-50 ring-red-200',
  critical: 'text-red-700 bg-red-50 ring-red-200',
  warning: 'text-amber-700 bg-amber-50 ring-amber-200',
  ok: 'text-slate-600 bg-slate-50 ring-slate-200',
  none: 'text-slate-400 bg-slate-50 ring-slate-200',
  paused: 'text-slate-700 bg-amber-50 ring-amber-200',
};

export const TIER_CLASS: Record<Tier, string> = {
  ENTERPRISE: 'bg-violet-100 text-violet-800',
  GROWTH: 'bg-sky-100 text-sky-800',
  STANDARD: 'bg-slate-100 text-slate-700',
};

export const SEVERITY_CLASS: Record<Severity, string> = {
  CRITICAL: 'bg-red-100 text-red-800',
  HIGH: 'bg-orange-100 text-orange-800',
  MEDIUM: 'bg-amber-100 text-amber-800',
  LOW: 'bg-slate-100 text-slate-700',
};

export const STATUS_CLASS: Record<Status, string> = {
  OPEN: 'bg-blue-50 text-blue-800 ring-blue-200',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  WAITING_ON_CUSTOMER: 'bg-amber-50 text-amber-800 ring-amber-200',
  ESCALATED: 'bg-red-50 text-red-800 ring-red-200',
  RESOLVED: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export function scoreClass(score: number): string {
  if (score >= 75) return 'bg-red-600 text-white';
  if (score >= 50) return 'bg-orange-500 text-white';
  if (score >= 25) return 'bg-amber-400 text-amber-950';
  return 'bg-slate-300 text-slate-800';
}

export const money = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : `$${Math.round(n / 1000)}K`;

export const timeAgo = (iso: string, now = Date.now()) => `${duration(now - new Date(iso).getTime())} ago`;
