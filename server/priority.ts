import type { Category, Severity, Status, Tier } from '../shared/types.js';

const SEVERITY_POINTS: Record<Severity, number> = { CRITICAL: 40, HIGH: 25, MEDIUM: 15, LOW: 5 };
const TIER_POINTS: Record<Tier, number> = { ENTERPRISE: 25, GROWTH: 10, STANDARD: 0 };
const CATEGORY_POINTS: Record<Category, number> = {
  SECURITY: 15,
  OUTAGE: 15,
  BILLING: 10,
  BUG: 5,
  FEATURE_REQUEST: 0,
};

const HOUR = 3_600_000;
const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const pts = (n: number) => `+${n}`;

export interface PriorityInput {
  severity: Severity;
  tier: Tier;
  category: Category;
  status: Status;
  slaDeadline: string;
  now?: number;
}

export interface PriorityResult {
  score: number;
  reasons: string[];
}

/**
 * Deterministic priority score (0-100). Every reason is "Label: +N" so the UI can show exact math.
 * SLA urgency is not applied to RESOLVED/CLOSED tickets, or while WAITING_ON_CUSTOMER (clock paused).
 */
export function computePriority(input: PriorityInput): PriorityResult {
  const now = input.now ?? Date.now();
  const sev = SEVERITY_POINTS[input.severity];
  const tier = TIER_POINTS[input.tier];
  const cat = CATEGORY_POINTS[input.category];

  let sla = 0;
  let slaLabel = 'SLA: not urgent';
  if (input.status === 'RESOLVED' || input.status === 'CLOSED') {
    slaLabel = 'SLA: ticket closed';
  } else if (input.status === 'WAITING_ON_CUSTOMER') {
    // The clock is stopped while we wait on the customer, so no breach/urgency points accrue.
    slaLabel = 'SLA Paused (Waiting on Customer)';
  } else {
    const remaining = new Date(input.slaDeadline).getTime() - now;
    if (remaining <= 0) {
      sla = 20;
      slaLabel = 'SLA: breached';
    } else if (remaining < 2 * HOUR) {
      sla = 15;
      slaLabel = 'SLA: under 2h remaining';
    } else if (remaining < 6 * HOUR) {
      sla = 8;
      slaLabel = 'SLA: under 6h remaining';
    }
  }

  const reasons = [
    `Severity (${title(input.severity)}): ${pts(sev)}`,
    `Customer tier (${title(input.tier)}): ${pts(tier)}`,
    `Category risk (${title(input.category)}): ${pts(cat)}`,
    `${slaLabel}: ${pts(sla)}`,
  ];
  return { score: Math.min(100, sev + tier + cat + sla), reasons };
}

const SLA_HOURS: Record<Severity, number> = { CRITICAL: 4, HIGH: 8, MEDIUM: 24, LOW: 72 };
const TIER_SLA_FACTOR: Record<Tier, number> = { ENTERPRISE: 0.5, GROWTH: 0.75, STANDARD: 1 };

/** SLA deadline for new tickets: severity target, tightened for higher tiers. */
export function computeSlaDeadline(severity: Severity, tier: Tier, from = Date.now()): string {
  return new Date(from + SLA_HOURS[severity] * TIER_SLA_FACTOR[tier] * HOUR).toISOString();
}
