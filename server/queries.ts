import { db } from './db.js';
import { computePriority, computeSlaDeadline } from './priority.js';
import { recommend } from './recommend.js';
import { duration } from './format.js';
import {
  STALE_HOURS, UNRESOLVED, URGENT_THRESHOLD,
  type Activity, type ActivityAction, type AutoAssignResult, type ClusterActionResult, type Category, type Cluster, type Customer, type Severity,
  type Stats, type Status, type Ticket, type TicketDetail, type TicketFilter, type User,
} from '../shared/types.js';

const HOUR = 3_600_000;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const UNRESOLVED_SQL = UNRESOLVED.map((s) => `'${s}'`).join(',');
/** Unresolved tickets whose SLA clock is running (WAITING_ON_CUSTOMER pauses it). */
const SLA_RUNNING_SQL = UNRESOLVED.filter((s) => s !== 'WAITING_ON_CUSTOMER').map((s) => `'${s}'`).join(',');
const USER_COLS = 'id, name, role, avatar, email';

const SELECT_TICKETS = `
  SELECT t.*, c.name AS customerName, c.tier AS customerTier, c.arr AS customerArr, u.name AS assigneeName
  FROM tickets t
  JOIN customers c ON c.id = t.customerId
  LEFT JOIN users u ON u.id = t.assigneeId`;

type TicketRow = Omit<Ticket, 'priorityReasons'> & { priorityReasons: string };
const hydrate = (r: TicketRow): Ticket => ({ ...r, priorityReasons: JSON.parse(r.priorityReasons) });

export const listUsers = () => db.prepare(`SELECT ${USER_COLS} FROM users ORDER BY id`).all() as User[];
export const listCustomers = () => db.prepare('SELECT * FROM customers ORDER BY name').all() as Customer[];

/** Scores depend on time (SLA), so re-evaluate unresolved tickets before reading. */
export function refreshPriorities(): void {
  const rows = db.prepare(`${SELECT_TICKETS} WHERE t.status IN (${UNRESOLVED_SQL})`).all() as TicketRow[];
  const upd = db.prepare('UPDATE tickets SET priorityScore = ?, priorityReasons = ? WHERE id = ?');
  db.transaction(() => {
    for (const r of rows) {
      const { score, reasons } = computePriority({ ...r, tier: r.customerTier });
      const json = JSON.stringify(reasons);
      if (score !== r.priorityScore || json !== r.priorityReasons) upd.run(score, json, r.id);
    }
  })();
}

/** Single place where a TicketFilter becomes SQL. Used by the queue API, the chat tool and the parser. */
export function queryTickets(f: TicketFilter = {}): Ticket[] {
  refreshPriorities();
  const where: string[] = [];
  const params: (string | number)[] = [];
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const inList = (col: string, vals: string[]) => {
    where.push(`${col} IN (${vals.map(() => '?').join(',')})`);
    params.push(...vals);
  };

  if (f.ticketNumber) { where.push('UPPER(t.ticketNumber) = ?'); params.push(f.ticketNumber.toUpperCase()); }
  if (f.search) {
    const like = `%${f.search.toLowerCase()}%`;
    where.push('(LOWER(t.title) LIKE ? OR LOWER(t.description) LIKE ? OR LOWER(t.ticketNumber) LIKE ? OR LOWER(c.name) LIKE ?)');
    params.push(like, like, like, like);
  }
  if (f.unresolvedOnly) where.push(`t.status IN (${UNRESOLVED_SQL})`);
  if (f.statuses?.length) inList('t.status', f.statuses);
  if (f.severities?.length) inList('t.severity', f.severities);
  if (f.categories?.length) inList('t.category', f.categories);
  if (f.customerId) { where.push('t.customerId = ?'); params.push(f.customerId); }
  if (f.customerName) { where.push('LOWER(c.name) LIKE ?'); params.push(`%${f.customerName.toLowerCase()}%`); }
  if (f.assigneeId) { where.push('t.assigneeId = ?'); params.push(f.assigneeId); }
  if (f.unassigned) where.push('t.assigneeId IS NULL');
  if (f.slaBreached) { where.push(`t.status IN (${SLA_RUNNING_SQL}) AND t.slaDeadline < ?`); params.push(nowIso); }
  if (f.slaAtRisk) {
    where.push(`t.status IN (${SLA_RUNNING_SQL}) AND t.slaDeadline >= ? AND t.slaDeadline < ?`);
    params.push(nowIso, new Date(now + 6 * HOUR).toISOString());
  }
  if (f.minPriority) { where.push('t.priorityScore >= ?'); params.push(f.minPriority); }
  if (f.stale) {
    where.push(`t.status = 'WAITING_ON_CUSTOMER' AND t.updatedAt < ?`);
    params.push(new Date(now - STALE_HOURS * HOUR).toISOString());
  }
  if (f.clusterTag) { where.push('t.clusterTag = ?'); params.push(f.clusterTag); }
  if (f.inCluster) where.push('t.clusterTag IS NOT NULL');

  const sql = `${SELECT_TICKETS} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY t.priorityScore DESC, t.slaDeadline ASC`;
  return (db.prepare(sql).all(...params) as TicketRow[]).map(hydrate);
}

/** Queue view: "mine" = assigned to me + unclaimed urgent; "breaches" = SLA-breached only. */
export function queueTickets(f: TicketFilter, view: string, userId: number): Ticket[] {
  let rows = queryTickets(f);
  if (view === 'mine') {
    rows = rows.filter(
      (t) => t.assigneeId === userId || (t.assigneeId === null && t.priorityScore >= URGENT_THRESHOLD),
    );
  } else if (view === 'breaches') {
    const now = Date.now();
    rows = rows.filter((t) => isSlaRunning(t) && new Date(t.slaDeadline).getTime() < now);
  }
  return rows;
}

const isSlaRunning = (t: Ticket) => UNRESOLVED.includes(t.status) && t.status !== 'WAITING_ON_CUSTOMER';

export function getStats(): Stats {
  const all = queryTickets({ unresolvedOnly: true });
  const now = Date.now();
  return {
    urgent: all.filter((t) => t.priorityScore >= URGENT_THRESHOLD).length,
    slaRisk: all.filter((t) => isSlaRunning(t) && new Date(t.slaDeadline).getTime() < now + 6 * HOUR).length,
    unassigned: all.filter((t) => t.assigneeId === null).length,
    unresolved: all.length,
    stale: queryTickets({ stale: true }).length,
  };
}

const humanize = (tag: string) =>
  tag.split('-').map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
const tierWord = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

export function getClusters(): Cluster[] {
  const groups = new Map<string, Ticket[]>();
  for (const t of queryTickets({ unresolvedOnly: true, inCluster: true })) {
    groups.set(t.clusterTag!, [...(groups.get(t.clusterTag!) ?? []), t]);
  }
  const clusters: Cluster[] = [];
  for (const [tag, ts] of groups) {
    if (ts.length < 3) continue;
    const customers = new Map(ts.map((t) => [t.customerId, t.customerTier]));
    const tiers = [...customers.values()];
    const uniqueTiers = [...new Set(tiers)];
    const tierSummary =
      uniqueTiers.length === 1
        ? `${customers.size} ${tierWord(uniqueTiers[0])} clients`
        : `${customers.size} clients (${uniqueTiers.map((u) => `${tiers.filter((x) => x === u).length} ${tierWord(u)}`).join(', ')})`;
    clusters.push({
      tag, label: humanize(tag), ticketCount: ts.length, customerCount: customers.size,
      tierSummary, ticketNumbers: ts.map((t) => t.ticketNumber),
    });
  }
  return clusters.sort((a, b) => b.ticketCount - a.ticketCount);
}

export function getTicketDetail(idOrNumber: string): TicketDetail {
  refreshPriorities();
  const isNum = /^\d+$/.test(idOrNumber);
  const row = db
    .prepare(`${SELECT_TICKETS} WHERE ${isNum ? 't.id = ?' : 'UPPER(t.ticketNumber) = UPPER(?)'}`)
    .get(isNum ? Number(idOrNumber) : idOrNumber) as TicketRow | undefined;
  if (!row) throw new HttpError(404, 'Ticket not found');
  const ticket = hydrate(row);
  const activities = db
    .prepare('SELECT * FROM ticket_activities WHERE ticketId = ? ORDER BY createdAt ASC, id ASC')
    .all(ticket.id) as Activity[];
  const { n } = db
    .prepare(`SELECT COUNT(*) AS n FROM tickets WHERE customerId = ? AND id != ? AND status IN (${UNRESOLVED_SQL})`)
    .get(ticket.customerId, ticket.id) as { n: number };
  return { ...ticket, activities, otherOpenForCustomer: n, recommendation: recommend(ticket) };
}

// ---------- mutations ----------

function actor(userId: number): User {
  const u = db.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(userId) as User | undefined;
  if (!u) throw new HttpError(400, 'Unknown acting user');
  return u;
}

function logActivity(ticketId: number, actorName: string, action: ActivityAction, note: string) {
  db.prepare('INSERT INTO ticket_activities (ticketId, actorName, action, note, createdAt) VALUES (?,?,?,?,?)')
    .run(ticketId, actorName, action, note, new Date().toISOString());
}

function loadTicket(id: number): Ticket {
  const row = db.prepare(`${SELECT_TICKETS} WHERE t.id = ?`).get(id) as TicketRow | undefined;
  if (!row) throw new HttpError(404, 'Ticket not found');
  return hydrate(row);
}

/**
 * Persist a status/assignee change, recompute the score, and manage the SLA clock:
 * entering WAITING_ON_CUSTOMER stops it; leaving pushes the deadline out by the time spent paused.
 * Returns a short suffix describing any SLA change, for the activity note.
 */
function applyUpdate(t: Ticket, patch: { status?: Status; assigneeId?: number | null }): string {
  const status = patch.status ?? t.status;
  const assigneeId = patch.assigneeId === undefined ? t.assigneeId : patch.assigneeId;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  let slaDeadline = t.slaDeadline;
  let slaPausedAt = t.slaPausedAt;
  let slaNote = '';
  if (status === 'WAITING_ON_CUSTOMER' && t.status !== 'WAITING_ON_CUSTOMER') {
    slaPausedAt = now;
    slaNote = ' · SLA clock paused';
  } else if (status !== 'WAITING_ON_CUSTOMER' && t.status === 'WAITING_ON_CUSTOMER') {
    if (t.slaPausedAt) {
      const paused = nowMs - new Date(t.slaPausedAt).getTime();
      slaDeadline = new Date(new Date(t.slaDeadline).getTime() + paused).toISOString();
      slaNote = ` · SLA clock resumed (deadline extended by ${duration(paused)})`;
    }
    slaPausedAt = null;
  }

  const { score, reasons } = computePriority({ ...t, status, slaDeadline, tier: t.customerTier });
  const closed = status === 'RESOLVED' || status === 'CLOSED';
  db.prepare(
    `UPDATE tickets SET status = ?, assigneeId = ?, priorityScore = ?, priorityReasons = ?, updatedAt = ?,
       resolvedAt = ?, slaDeadline = ?, slaPausedAt = ? WHERE id = ?`,
  ).run(status, assigneeId, score, JSON.stringify(reasons), now, closed ? t.resolvedAt ?? now : null,
    slaDeadline, slaPausedAt, t.id);
  return slaNote;
}

const label = (s: string) => s.replace(/_/g, ' ');

export function createTicket(input: {
  title: string; description: string; category: Category; severity: Severity;
  customerId: number; actorId: number;
}): Ticket {
  const user = actor(input.actorId);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(input.customerId) as Customer | undefined;
  if (!customer) throw new HttpError(400, 'Unknown customer');

  return db.transaction(() => {
    const last = db.prepare('SELECT ticketNumber FROM tickets ORDER BY id DESC LIMIT 1').get() as { ticketNumber: string } | undefined;
    const next = last ? Number(last.ticketNumber.split('-')[1]) + 1 : 1042;
    const now = new Date().toISOString();
    const slaDeadline = computeSlaDeadline(input.severity, customer.tier);
    const { score, reasons } = computePriority({ ...input, tier: customer.tier, status: 'OPEN', slaDeadline });
    const id = Number(
      db.prepare(
        `INSERT INTO tickets (ticketNumber, title, description, category, severity, status, priorityScore,
           priorityReasons, clusterTag, slaDeadline, createdAt, updatedAt, resolvedAt, customerId, assigneeId)
         VALUES (?,?,?,?,?,'OPEN',?,?,NULL,?,?,?,NULL,?,NULL)`,
      ).run(`SUP-${next}`, input.title, input.description, input.category, input.severity, score,
        JSON.stringify(reasons), slaDeadline, now, now, customer.id).lastInsertRowid,
    );
    logActivity(id, user.name, 'CREATED', `Ticket created on behalf of ${customer.name}`);
    return loadTicket(id);
  })();
}

export function changeStatus(id: number, status: Status, actorId: number): Ticket {
  const user = actor(actorId);
  return db.transaction(() => {
    const t = loadTicket(id);
    if (t.status === status) return t;
    const sla = applyUpdate(t, { status });
    logActivity(id, user.name, status === 'ESCALATED' ? 'ESCALATED' : 'STATUS_CHANGED',
      `Status changed from ${label(t.status)} to ${label(status)}${sla}`);
    return loadTicket(id);
  })();
}

export function claimTicket(id: number, actorId: number): Ticket {
  const user = actor(actorId);
  return db.transaction(() => {
    const t = loadTicket(id);
    if (t.status === 'RESOLVED' || t.status === 'CLOSED') throw new HttpError(409, 'Ticket is already closed');
    const status: Status = t.status === 'OPEN' ? 'IN_PROGRESS' : t.status;
    applyUpdate(t, { assigneeId: user.id, status });
    logActivity(id, user.name, 'ASSIGNED', `Claimed by ${user.name}${t.assigneeName ? ` (was ${t.assigneeName})` : ''}`);
    if (status !== t.status) logActivity(id, user.name, 'STATUS_CHANGED', `Status changed from ${label(t.status)} to ${label(status)}`);
    return loadTicket(id);
  })();
}

export function escalateTicket(id: number, actorId: number): Ticket {
  const user = actor(actorId);
  return db.transaction(() => {
    const t = loadTicket(id);
    if (t.status === 'RESOLVED' || t.status === 'CLOSED') throw new HttpError(409, 'Ticket is already closed');
    if (t.status === 'ESCALATED') throw new HttpError(409, 'Ticket is already escalated');
    const sla = applyUpdate(t, { status: 'ESCALATED' });
    logActivity(id, user.name, 'ESCALATED', `Escalated by ${user.name} (was ${label(t.status)})${sla}`);
    return loadTicket(id);
  })();
}

export function addNote(id: number, note: string, actorId: number): void {
  const user = actor(actorId);
  loadTicket(id);
  db.transaction(() => {
    logActivity(id, user.name, 'NOTE_ADDED', note);
    db.prepare('UPDATE tickets SET updatedAt = ? WHERE id = ?').run(new Date().toISOString(), id);
  })();
}

// ---------- bulk cluster actions ----------

/** Escalate or resolve every unresolved ticket in an incident cluster, with one shared root-cause note. */
export function bulkClusterAction(tag: string, action: 'ESCALATE' | 'RESOLVE', note: string, actorId: number): ClusterActionResult {
  const user = actor(actorId);
  return db.transaction(() => {
    const tickets = (db.prepare(`${SELECT_TICKETS} WHERE t.clusterTag = ? AND t.status IN (${UNRESOLVED_SQL}) ORDER BY t.id`)
      .all(tag) as TicketRow[]).map(hydrate);
    if (!tickets.length) throw new HttpError(404, 'No unresolved tickets in that cluster');
    const target: Status = action === 'ESCALATE' ? 'ESCALATED' : 'RESOLVED';
    let changed = 0;
    for (const t of tickets) {
      if (t.status === target) {
        logActivity(t.id, user.name, 'NOTE_ADDED', `Cluster escalation note: ${note}`);
        continue;
      }
      const sla = applyUpdate(t, { status: target });
      logActivity(t.id, user.name, action === 'ESCALATE' ? 'ESCALATED' : 'STATUS_CHANGED',
        `${action === 'ESCALATE' ? 'Bulk escalated' : 'Bulk resolved'} with incident cluster "${tag}" ` +
        `(was ${label(t.status)}). Root cause: ${note}${sla}`);
      changed++;
    }
    return { action, tag, affected: tickets.length, changed, ticketNumbers: tickets.map((t) => t.ticketNumber) };
  })();
}

// ---------- load-balanced auto-assign ----------

const LOAD_PER_TICKET = 10;

/**
 * Assign unassigned, unresolved tickets (all of them, or just `onlyTicketId`) to Support Agents.
 * Workload = sum(priorityScore) + 10 per ticket over the agent's active tickets (OPEN, IN_PROGRESS,
 * ESCALATED; waiting-on-customer and closed work is excluded). Highest-priority tickets are placed
 * first and each placement updates the load, so work spreads evenly instead of piling on one agent.
 */
export function autoAssign(actorId: number, onlyTicketId?: number): AutoAssignResult {
  const user = actor(actorId);
  return db.transaction(() => {
    const agents = db.prepare("SELECT id, name FROM users WHERE role = 'AGENT' ORDER BY id").all() as { id: number; name: string }[];
    if (!agents.length) throw new HttpError(409, 'There are no support agents to assign to');

    const load = new Map(agents.map((a) => [a.id, { count: 0, score: 0 }]));
    const rows = db.prepare(`SELECT assigneeId, COUNT(*) AS n, COALESCE(SUM(priorityScore), 0) AS s FROM tickets
      WHERE assigneeId IS NOT NULL AND status IN ('OPEN','IN_PROGRESS','ESCALATED') GROUP BY assigneeId`)
      .all() as { assigneeId: number; n: number; s: number }[];
    for (const r of rows) { const l = load.get(r.assigneeId); if (l) { l.count = r.n; l.score = r.s; } }
    const weight = (id: number) => load.get(id)!.score + LOAD_PER_TICKET * load.get(id)!.count;

    let queue = queryTickets({ unresolvedOnly: true, unassigned: true });
    if (onlyTicketId !== undefined) {
      const one = loadTicket(onlyTicketId);
      if (one.status === 'RESOLVED' || one.status === 'CLOSED') throw new HttpError(409, 'Ticket is already closed');
      if (one.assigneeId !== null) throw new HttpError(409, 'Ticket is already assigned');
      queue = queue.filter((t) => t.id === onlyTicketId);
    }

    const result: AutoAssignResult = { assigned: [], summary: [] };
    const counts = new Map<string, number>();
    for (const t of queue) {
      const pick = [...agents].sort((a, b) =>
        weight(a.id) - weight(b.id) || load.get(a.id)!.count - load.get(b.id)!.count || a.id - b.id)[0];
      applyUpdate(t, { assigneeId: pick.id });
      logActivity(t.id, user.name, 'ASSIGNED', `Auto-assigned to ${pick.name} (lowest active workload)`);
      if (t.status !== 'WAITING_ON_CUSTOMER') {
        const l = load.get(pick.id)!;
        l.count++; l.score += t.priorityScore;
      }
      counts.set(pick.name, (counts.get(pick.name) ?? 0) + 1);
      result.assigned.push({ ticketNumber: t.ticketNumber, title: t.title, agentName: pick.name });
    }
    result.summary = [...counts].map(([agentName, count]) => ({ agentName, count })).sort((a, b) => b.count - a.count);
    return result;
  })();
}
