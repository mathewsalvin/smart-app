import { queryTickets, listUsers } from './queries.js';
import { describeFilter, slaText } from './format.js';
import type { ChatTurn } from './chat.js';
import {
  CATEGORIES, SEVERITIES, STATUSES,
  type ChatResponse, type Ticket, type TicketFilter, type User,
} from '../shared/types.js';

export type Provider = 'anthropic' | 'openai';
export const llmProvider = (): Provider | null =>
  process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? 'anthropic' : process.env.OPENAI_API_KEY ? 'openai' : null;

const TOOL_NAME = 'search_tickets';
const TOOL_DESC =
  'Search the live support-ticket database. All filters are ANDed. Results are sorted by priority score descending. ' +
  'Call this for every question about tickets; never answer from memory.';
const TOOL_SCHEMA = {
  type: 'object',
  properties: {
    ticketNumber: { type: 'string', description: 'Exact ticket number such as SUP-1042' },
    search: { type: 'string', description: 'Free text matched against title, description and customer name' },
    unresolvedOnly: { type: 'boolean', description: 'Only OPEN, IN_PROGRESS, WAITING_ON_CUSTOMER, ESCALATED' },
    statuses: { type: 'array', items: { type: 'string', enum: STATUSES } },
    severities: { type: 'array', items: { type: 'string', enum: SEVERITIES } },
    categories: { type: 'array', items: { type: 'string', enum: CATEGORIES } },
    customerName: { type: 'string', description: 'Customer name or part of it' },
    assigneeName: { type: 'string', description: 'Full name of the assigned employee' },
    unassigned: { type: 'boolean' },
    slaBreached: { type: 'boolean', description: 'Unresolved tickets past their SLA deadline. Excludes WAITING_ON_CUSTOMER tickets: their SLA clock is paused' },
    slaAtRisk: { type: 'boolean', description: 'Unresolved tickets whose SLA is due within 6 hours (excludes paused WAITING_ON_CUSTOMER tickets)' },
    minPriority: { type: 'number', description: 'Minimum priority score 0-100. "Urgent" means >= 75' },
    stale: { type: 'boolean', description: 'WAITING_ON_CUSTOMER with no activity for more than 48h' },
    inCluster: { type: 'boolean', description: 'Tickets that belong to a shared incident cluster' },
  },
} as const;

const pick = <T extends string>(v: unknown, allowed: readonly T[]): T[] | undefined => {
  const arr = (Array.isArray(v) ? v : []).filter((x): x is T => allowed.includes(x as T));
  return arr.length ? arr : undefined;
};

/** Never trust model-supplied arguments: whitelist keys and validate every value. */
export function sanitizeFilter(raw: Record<string, unknown>, users: User[]): TicketFilter {
  const f: TicketFilter = {};
  const str = (k: string) => (typeof raw[k] === 'string' && raw[k] ? (raw[k] as string).slice(0, 100) : undefined);
  const bool = (k: string) => (raw[k] === true ? true : undefined);
  f.ticketNumber = str('ticketNumber');
  f.search = str('search');
  f.unresolvedOnly = bool('unresolvedOnly');
  f.statuses = pick(raw.statuses, STATUSES);
  f.severities = pick(raw.severities, SEVERITIES);
  f.categories = pick(raw.categories, CATEGORIES);
  f.customerName = str('customerName');
  const who = str('assigneeName')?.toLowerCase();
  if (who) f.assigneeId = users.find((u) => u.name.toLowerCase().includes(who))?.id ?? -1;
  f.unassigned = bool('unassigned');
  f.slaBreached = bool('slaBreached');
  f.slaAtRisk = bool('slaAtRisk');
  f.stale = bool('stale');
  f.inCluster = bool('inCluster');
  if (typeof raw.minPriority === 'number') f.minPriority = Math.max(0, Math.min(100, raw.minPriority));
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as TicketFilter;
}

const brief = (t: Ticket) => ({
  ticketNumber: t.ticketNumber, title: t.title, status: t.status, severity: t.severity, category: t.category,
  priorityScore: t.priorityScore, priorityReasons: t.priorityReasons, customer: t.customerName,
  tier: t.customerTier, assignee: t.assigneeName, sla: slaText(t), lastUpdated: t.updatedAt, clusterTag: t.clusterTag,
});

const systemPrompt = (me: User | null) =>
  `You are the support assistant for a customer-support team. Current time: ${new Date().toISOString()}. ` +
  `The user is ${me ? `${me.name} (${me.role})` : 'a support employee'}; "my tickets" means tickets assigned to them.\n` +
  `Rules: 1) Use the ${TOOL_NAME} tool for every question and base the answer ONLY on its results. ` +
  `2) Cite every ticket you mention as [SUP-XXXX] exactly as in the data. 3) Never invent tickets, counts or customers; ` +
  `if the tool returns nothing, say so. 4) Be concise: a one-line summary then a short bullet list ("- [SUP-1042] why it matters"). ` +
  `5) "Urgent" means priority score >= 75. WAITING_ON_CUSTOMER tickets have a paused SLA clock, so they are never "breached". Use plain text with **bold** only.`;

interface Ctx { users: User[]; seen: Set<string>; lastFilter: TicketFilter | null; calls: number }

function runTool(input: Record<string, unknown>, ctx: Ctx): string {
  const filter = sanitizeFilter(input, ctx.users);
  const tickets = queryTickets(filter);
  ctx.calls++;
  ctx.lastFilter = filter;
  tickets.forEach((t) => ctx.seen.add(t.ticketNumber));
  return JSON.stringify({ matched: tickets.length, tickets: tickets.slice(0, 25).map(brief) });
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<any>;
}

const MAX_STEPS = 4;

/** Supports the official API (x-api-key) and gateways that use a bearer token (ANTHROPIC_AUTH_TOKEN). */
function anthropicHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'anthropic-version': '2023-06-01' };
  if (process.env.ANTHROPIC_API_KEY) h['x-api-key'] = process.env.ANTHROPIC_API_KEY;
  if (process.env.ANTHROPIC_AUTH_TOKEN) h.authorization = `Bearer ${process.env.ANTHROPIC_AUTH_TOKEN}`;
  return h;
}

async function anthropicLoop(messages: any[], me: User | null, ctx: Ctx): Promise<string> {
  const model = process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5';
  for (let step = 0; step < MAX_STEPS; step++) {
    const data = await post(
      `${(process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '')}/v1/messages`,
      anthropicHeaders(),
      {
        model, max_tokens: 1024, system: systemPrompt(me), messages,
        // Forced tool_choice is not supported by every model/gateway, so grounding is enforced in
        // runLlm instead: an answer produced without a database query is rejected.
        tools: [{ name: TOOL_NAME, description: TOOL_DESC, input_schema: TOOL_SCHEMA }],
      },
    );
    const uses = (data.content as any[]).filter((b) => b.type === 'tool_use');
    if (!uses.length) return (data.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    messages.push({ role: 'assistant', content: data.content });
    messages.push({
      role: 'user',
      content: uses.map((u) => ({ type: 'tool_result', tool_use_id: u.id, content: runTool(u.input ?? {}, ctx) })),
    });
  }
  throw new Error('Too many tool steps');
}

async function openaiLoop(messages: any[], me: User | null, ctx: Ctx): Promise<string> {
  const model = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
  messages.unshift({ role: 'system', content: systemPrompt(me) });
  for (let step = 0; step < MAX_STEPS; step++) {
    const data = await post(
      'https://api.openai.com/v1/chat/completions',
      { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      {
        model, messages,
        tools: [{ type: 'function', function: { name: TOOL_NAME, description: TOOL_DESC, parameters: TOOL_SCHEMA } }],
        tool_choice: ctx.calls === 0 ? 'required' : 'auto',
      },
    );
    const msg = data.choices[0].message;
    if (!msg.tool_calls?.length) return msg.content ?? '';
    messages.push(msg);
    for (const call of msg.tool_calls) {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(call.function.arguments || '{}'); } catch { /* treat as empty filter */ }
      messages.push({ role: 'tool', tool_call_id: call.id, content: runTool(args, ctx) });
    }
  }
  throw new Error('Too many tool steps');
}

export async function runLlm(message: string, history: ChatTurn[], me: User | null): Promise<ChatResponse | null> {
  const provider = llmProvider();
  if (!provider) return null;
  const messages: any[] = [...history.slice(-6), { role: 'user', content: message }];
  const ctx: Ctx = { users: listUsers(), seen: new Set(), lastFilter: null, calls: 0 };
  const answer = provider === 'anthropic' ? await anthropicLoop(messages, me, ctx) : await openaiLoop(messages, me, ctx);
  if (!ctx.calls || !answer.trim()) throw new Error('Model did not query the database');
  // Any [SUP-XXXX] the model cites that no query returned is marked, never linked.
  const verified = answer.replace(/\[(SUP-\d+)\]/gi, (m, id: string) =>
    ctx.seen.has(id.toUpperCase()) ? m : `${id} (not in query results)`);
  return {
    answer: verified, mode: 'ai', checked: ctx.seen.size, filter: ctx.lastFilter,
    filterDescription:
      describeFilter(ctx.lastFilter ?? {}) + (ctx.calls > 1 ? ` (last of ${ctx.calls} queries)` : ''),
  };
}
