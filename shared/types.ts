export type Tier = 'ENTERPRISE' | 'GROWTH' | 'STANDARD';
export type Role = 'AGENT' | 'TEAM_LEAD';
export type Category = 'OUTAGE' | 'SECURITY' | 'BILLING' | 'BUG' | 'FEATURE_REQUEST';
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type Status =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'WAITING_ON_CUSTOMER'
  | 'ESCALATED'
  | 'RESOLVED'
  | 'CLOSED';
export type ActivityAction = 'CREATED' | 'STATUS_CHANGED' | 'ESCALATED' | 'ASSIGNED' | 'NOTE_ADDED';

export const TIERS: Tier[] = ['ENTERPRISE', 'GROWTH', 'STANDARD'];
export const CATEGORIES: Category[] = ['OUTAGE', 'SECURITY', 'BILLING', 'BUG', 'FEATURE_REQUEST'];
export const SEVERITIES: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
export const STATUSES: Status[] = [
  'OPEN',
  'IN_PROGRESS',
  'WAITING_ON_CUSTOMER',
  'ESCALATED',
  'RESOLVED',
  'CLOSED',
];
export const UNRESOLVED: Status[] = ['OPEN', 'IN_PROGRESS', 'WAITING_ON_CUSTOMER', 'ESCALATED'];

export const URGENT_THRESHOLD = 75;
export const STALE_HOURS = 48;

export interface Customer {
  id: number;
  name: string;
  tier: Tier;
  arr: number;
  contactEmail: string;
}

export interface User {
  id: number;
  name: string;
  role: Role;
  avatar: string;
  email: string;
}

export interface Ticket {
  id: number;
  ticketNumber: string;
  title: string;
  description: string;
  category: Category;
  severity: Severity;
  status: Status;
  priorityScore: number;
  priorityReasons: string[];
  clusterTag: string | null;
  slaDeadline: string;
  /** Set while status is WAITING_ON_CUSTOMER: the moment the SLA clock stopped. */
  slaPausedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  customerId: number;
  assigneeId: number | null;
  customerName: string;
  customerTier: Tier;
  customerArr: number;
  assigneeName: string | null;
}

export interface Activity {
  id: number;
  ticketId: number;
  actorName: string;
  action: ActivityAction;
  note: string;
  createdAt: string;
}

export interface Recommendation {
  nextAction: string;
  draftReply: string;
}

export interface TicketDetail extends Ticket {
  activities: Activity[];
  otherOpenForCustomer: number;
  recommendation: Recommendation;
}

export interface Stats {
  urgent: number;
  slaRisk: number;
  unresolved: number;
  stale: number;
  unassigned: number;
}

export interface Cluster {
  tag: string;
  label: string;
  ticketCount: number;
  customerCount: number;
  tierSummary: string;
  ticketNumbers: string[];
}

/** Structured filter used by the queue API, the chat tool, and the deterministic parser. */
export interface TicketFilter {
  ticketNumber?: string;
  search?: string;
  unresolvedOnly?: boolean;
  statuses?: Status[];
  severities?: Severity[];
  categories?: Category[];
  customerId?: number;
  customerName?: string;
  assigneeId?: number;
  unassigned?: boolean;
  slaBreached?: boolean;
  slaAtRisk?: boolean;
  minPriority?: number;
  stale?: boolean;
  clusterTag?: string;
  inCluster?: boolean;
}

export interface AutoAssignResult {
  assigned: { ticketNumber: string; title: string; agentName: string }[];
  summary: { agentName: string; count: number }[];
}

export interface ClusterActionResult {
  action: 'ESCALATE' | 'RESOLVE';
  tag: string;
  affected: number;
  changed: number;
  ticketNumbers: string[];
}

export interface DuplicateMatch {
  id: number;
  ticketNumber: string;
  title: string;
  status: Status;
  severity: Severity;
  customerName: string;
  customerTier: Tier;
  createdAt: string;
  /** 0-100 text similarity, with a small boost when it is the same customer. */
  similarity: number;
  level: 'LIKELY' | 'RELATED';
  sameCustomer: boolean;
  /** The most distinctive words the two tickets share, for explaining the match. */
  sharedTerms: string[];
}

export interface ChatResponse {
  answer: string;
  checked: number;
  filterDescription: string;
  filter: TicketFilter | null;
  mode: 'ai' | 'rules';
}
