import { config } from 'dotenv';
// The project's .env wins over variables inherited from the shell (e.g. another tool's ANTHROPIC_MODEL).
config({ override: true });
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { db } from './db.js';
import { seedIfEmpty } from './seed.js';
import * as q from './queries.js';
import { answerChat, type ChatTurn } from './chat.js';
import { llmProvider } from './llm.js';
import { findDuplicates } from './duplicates.js';
import { bearer, currentUser, login, logout, requireAuth } from './auth.js';
import { computePriority, computeSlaDeadline } from './priority.js';
import {
  CATEGORIES, SEVERITIES, STATUSES,
  type Category, type Severity, type Status, type TicketFilter, type User,
} from '../shared/types.js';

if (seedIfEmpty()) console.log('[db] seeded demo data');

const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

const bad = (msg: string) => new q.HttpError(400, msg);
const text = (v: unknown, name: string, max: number): string => {
  if (typeof v !== 'string' || !v.trim()) throw bad(`${name} is required`);
  if (v.length > max) throw bad(`${name} is too long`);
  return v.trim();
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], name: string): T => {
  if (!list.includes(v as T)) throw bad(`${name} must be one of ${list.join(', ')}`);
  return v as T;
};
const int = (v: unknown, name: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw bad(`${name} must be a positive integer`);
  return n;
};
const handler = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) => {
  try { Promise.resolve(fn(req, res)).catch(next); } catch (e) { next(e); }
};
const qs = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

// ---------- public ----------
app.get('/api/health', (_req, res) => res.json({ ok: true, ai: llmProvider() ?? 'rules' }));

app.post('/api/auth/login', handler((req, res) => {
  const result = login(text(req.body?.email, 'email', 200), text(req.body?.password, 'password', 200));
  if (!result) throw new q.HttpError(401, 'Invalid email or password');
  res.json(result);
}));

/** One agent and one team lead, for the one-click demo cards on the login page. */
app.get('/api/auth/demo', handler((_req, res) => {
  const users = q.listUsers();
  const pick = [users.find((u) => u.role === 'AGENT'), users.find((u) => u.role === 'TEAM_LEAD')];
  res.json(pick.filter((u): u is User => !!u));
}));

// ---------- everything below requires a valid session ----------
app.use('/api', requireAuth);

app.get('/api/auth/me', handler((_req, res) => res.json(currentUser(res))));
app.post('/api/auth/logout', handler((req, res) => {
  const token = bearer(req);
  if (token) logout(token);
  res.json({ ok: true });
}));

app.get('/api/bootstrap', handler((_req, res) =>
  res.json({ customers: q.listCustomers(), aiProvider: llmProvider() })));

app.get('/api/tickets', handler((req, res) => {
  const f: TicketFilter = {};
  if (qs(req.query.search)) f.search = qs(req.query.search);
  if (req.query.unresolved === 'true') f.unresolvedOnly = true;
  if (qs(req.query.status)) f.statuses = [oneOf(req.query.status, STATUSES, 'status')];
  if (qs(req.query.severity)) f.severities = [oneOf(req.query.severity, SEVERITIES, 'severity')];
  if (qs(req.query.customerId)) f.customerId = int(req.query.customerId, 'customerId');
  if (qs(req.query.cluster)) f.clusterTag = qs(req.query.cluster);
  res.json(q.queueTickets(f, qs(req.query.view) ?? 'all', currentUser(res).id));
}));

app.post('/api/tickets', handler((req, res) => {
  const b = req.body ?? {};
  const ticket = q.createTicket({
    title: text(b.title, 'title', 200),
    description: text(b.description, 'description', 4000),
    category: oneOf<Category>(b.category, CATEGORIES, 'category'),
    severity: oneOf<Severity>(b.severity, SEVERITIES, 'severity'),
    customerId: int(b.customerId, 'customerId'),
    actorId: currentUser(res).id,
  });
  res.status(201).json(ticket);
}));

// Registered before /:id routes so "auto-assign" is never read as a ticket id.
/** Reassigning work across the team is a lead decision: Team Lead only, enforced here and not just hidden in the UI. */
const requireLead = (res: Response): User => {
  const user = currentUser(res);
  if (user.role !== 'TEAM_LEAD') throw new q.HttpError(403, 'Only a Team Lead can use Smart Auto-Assign');
  return user;
};
app.post('/api/tickets/auto-assign', handler((_req, res) => res.json(q.autoAssign(requireLead(res).id))));
app.post('/api/tickets/:id/auto-assign', handler((req, res) =>
  res.json(q.autoAssign(requireLead(res).id, int(req.params.id, 'id')))));

/** Pre-submit check for the New Request form: does this look like something already reported? */
app.post('/api/tickets/duplicates', handler((req, res) => {
  const b = req.body ?? {};
  const title = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : '';
  if (title.length < 4) return res.json([]);
  const description = typeof b.description === 'string' ? b.description.slice(0, 4000) : '';
  const customerId = b.customerId === undefined || b.customerId === '' ? undefined : int(b.customerId, 'customerId');
  res.json(findDuplicates({ title, description, customerId }));
}));

app.get('/api/tickets/:id/duplicates', handler((req, res) => {
  const t = q.getTicketDetail(req.params.id);
  res.json(findDuplicates({ title: t.title, description: t.description, customerId: t.customerId, excludeId: t.id }));
}));

app.get('/api/tickets/:id', handler((req, res) => res.json(q.getTicketDetail(req.params.id))));

app.patch('/api/tickets/:id/status', handler((req, res) =>
  res.json(q.changeStatus(int(req.params.id, 'id'), oneOf<Status>(req.body?.status, STATUSES, 'status'), currentUser(res).id))));
app.post('/api/tickets/:id/claim', handler((req, res) =>
  res.json(q.claimTicket(int(req.params.id, 'id'), currentUser(res).id))));
app.post('/api/tickets/:id/escalate', handler((req, res) =>
  res.json(q.escalateTicket(int(req.params.id, 'id'), currentUser(res).id))));
app.post('/api/tickets/:id/notes', handler((req, res) => {
  q.addNote(int(req.params.id, 'id'), text(req.body?.note, 'note', 2000), currentUser(res).id);
  res.status(201).json({ ok: true });
}));

app.post('/api/priority-preview', handler((req, res) => {
  const b = req.body ?? {};
  const customer = q.listCustomers().find((c) => c.id === int(b.customerId, 'customerId'));
  if (!customer) throw bad('Unknown customer');
  const category = oneOf<Category>(b.category, CATEGORIES, 'category');
  const severity = oneOf<Severity>(b.severity, SEVERITIES, 'severity');
  const slaDeadline = computeSlaDeadline(severity, customer.tier);
  const { score, reasons } = computePriority({ severity, category, tier: customer.tier, status: 'OPEN', slaDeadline });
  res.json({ score, reasons, slaDeadline, tier: customer.tier });
}));

app.get('/api/stats', handler((_req, res) => res.json(q.getStats())));
app.get('/api/clusters', handler((_req, res) => res.json(q.getClusters())));

/**
 * Bulk action on an incident cluster. The acting user is taken from the session; any `actorName` in the
 * body is ignored so history cannot be attributed to someone else. Resolving is Team Lead only.
 */
app.patch('/api/clusters/:tag', handler((req, res) => {
  const user = currentUser(res);
  const action = oneOf(req.body?.action, ['ESCALATE', 'RESOLVE'] as const, 'action');
  if (action === 'RESOLVE' && user.role !== 'TEAM_LEAD') {
    throw new q.HttpError(403, 'Only a Team Lead can resolve a whole cluster');
  }
  res.json(q.bulkClusterAction(req.params.tag, action, text(req.body?.note, 'note', 500), user.id));
}));

app.post('/api/chat', handler(async (req, res) => {
  const message = text(req.body?.message, 'message', 1000);
  const history: ChatTurn[] = Array.isArray(req.body?.history)
    ? req.body.history
        .filter((h: any) => (h?.role === 'user' || h?.role === 'assistant') && typeof h.content === 'string')
        .map((h: any) => ({ role: h.role, content: h.content.slice(0, 2000) }))
    : [];
  res.json(await answerChat(message, history, currentUser(res).id));
}));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof q.HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

void db; // schema + migrations run on import
const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`[api] listening on http://localhost:${port} (chat: ${llmProvider() ?? 'deterministic parser'})`));
