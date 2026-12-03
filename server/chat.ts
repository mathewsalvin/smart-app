import { listCustomers, listUsers, queryTickets } from './queries.js';
import { describeFilter, ticketLine } from './format.js';
import { runLlm, llmProvider } from './llm.js';
import type { ChatResponse, Customer, Ticket, TicketFilter, User } from '../shared/types.js';

export interface ChatTurn { role: 'user' | 'assistant'; content: string }
const MAX_LISTED = 10;

export interface Parsed { filter: TicketFilter; recognized: boolean; wantsCount: boolean }

/** Deterministic natural-language -> structured filter. No model involved, so it is fully predictable. */
export function parseQuestion(question: string, customers: Customer[], users: User[], currentUserId: number): Parsed {
  const text = question.toLowerCase();
  const f: TicketFilter = {};
  let signals = 0;
  const has = (re: RegExp) => re.test(text);
  const hit = () => { signals++; };

  const num = text.match(/sup-?\s?(\d{3,5})/);
  if (num) { f.ticketNumber = `SUP-${num[1]}`; hit(); }

  for (const c of customers) {
    const first = c.name.toLowerCase().split(/[\s&]+/)[0];
    if (text.includes(c.name.toLowerCase()) || (first.length >= 4 && new RegExp(`\\b${first}`).test(text))) {
      f.customerName = c.name; hit(); break;
    }
  }

  if (has(/\b(my|mine)\b|assigned to me/)) { f.assigneeId = currentUserId; hit(); }
  for (const u of users) {
    if (new RegExp(`\\b${u.name.split(' ')[0].toLowerCase()}\\b`).test(text)) { f.assigneeId = u.id; hit(); break; }
  }
  if (has(/unassigned|unclaimed|no owner|nobody|not (yet )?(assigned|claimed)/)) { f.unassigned = true; hit(); }

  const explicitClosed = has(/\b(resolved|solved|closed)\b/) && !has(/unresolved|not resolved|not closed/);
  if (has(/waiting (on|for)|awaiting|stuck|customer (reply|response)|pending customer/)) { f.statuses = ['WAITING_ON_CUSTOMER']; hit(); }
  else if (has(/escalated|escalation/)) { f.statuses = ['ESCALATED']; hit(); }
  else if (has(/in progress|being worked|working on/)) { f.statuses = ['IN_PROGRESS']; hit(); }
  else if (explicitClosed) {
    f.statuses = has(/\bclosed\b/) ? ['CLOSED'] : ['RESOLVED'];
    if (has(/resolved|solved/) && has(/\bclosed\b/)) f.statuses = ['RESOLVED', 'CLOSED'];
    hit();
  }

  if (has(/stale|gone quiet|no (response|reply)|unresponsive|over 48|longer than 48/)) { f.stale = true; hit(); }
  if (has(/breach|overdue|past (the )?(sla|due)|missed (the )?sla|\blate\b/)) { f.slaBreached = true; hit(); }
  if (has(/at risk|about to|close to|running out|due soon|expir|approaching|next \d* ?hours?/)) { f.slaAtRisk = true; hit(); }
  if (has(/urgent|right now|immediately|highest priority|top priority|high[- ]priority|handle first|most important|first\b/)) { f.minPriority = 75; hit(); }
  if (has(/cluster|incident|same issue|multiple customers|shared/)) { f.inCluster = true; hit(); }

  const sev: TicketFilter['severities'] = [];
  if (has(/\bcritical\b/)) sev.push('CRITICAL');
  if (has(/\bhigh\b(?![- ]priority)/)) sev.push('HIGH');
  if (has(/\bmedium\b/)) sev.push('MEDIUM');
  if (has(/\blow\b/)) sev.push('LOW');
  if (sev.length) { f.severities = sev; hit(); }

  const cats: TicketFilter['categories'] = [];
  if (has(/outage|downtime|\bdown\b/)) cats.push('OUTAGE');
  if (has(/security|suspicious|vulnerab|\bmfa\b/)) cats.push('SECURITY');
  if (has(/billing|invoice|refund|charge|payment/)) cats.push('BILLING');
  if (has(/\bbugs?\b/)) cats.push('BUG');
  if (has(/feature/)) cats.push('FEATURE_REQUEST');
  if (cats.length) { f.categories = cats; hit(); }

  const generic = has(/\b(tickets?|requests?|issues?|cases?|unresolved|outstanding|open|pending)\b/);
  if (generic) hit();

  const allWanted = has(/\ball (the )?tickets|including resolved|every ticket|everything/);
  f.unresolvedOnly = !(f.ticketNumber || f.statuses?.some((s) => s === 'RESOLVED' || s === 'CLOSED') || allWanted);

  return { filter: f, recognized: signals > 0, wantsCount: has(/how many|\bcount\b|number of/) };
}

export function composeAnswer(tickets: Ticket[], p: Parsed): string {
  const n = tickets.length;
  if (p.filter.ticketNumber) {
    if (!n) return `I couldn't find ticket ${p.filter.ticketNumber} in the database.`;
    const t = tickets[0];
    return [
      `Here is what the database says about [${t.ticketNumber}]:`,
      ticketLine(t),
      `Priority breakdown: ${t.priorityReasons.join('; ')}.`,
    ].join('\n');
  }
  if (!n) return 'No tickets match that question right now.';
  const shown = tickets.slice(0, MAX_LISTED);
  const head = p.wantsCount
    ? `**${n}** ticket${n === 1 ? '' : 's'} match.`
    : `Found **${n}** ticket${n === 1 ? '' : 's'}, highest priority first:`;
  const more = n > shown.length ? `\n…and ${n - shown.length} more (open the queue to see them all).` : '';
  return `${head}\n${shown.map((t) => ticketLine(t)).join('\n')}${more}`;
}

const HELP =
  "I can answer questions about live tickets. Try: “Which requests are urgent right now?”, “What is still unresolved for Acme Global Corp?”, “Which tickets have breached SLA?” or “What is stuck waiting on a customer?”";

function answerWithRules(message: string, userId: number): ChatResponse {
  const parsed = parseQuestion(message, listCustomers(), listUsers(), userId);
  if (!parsed.recognized) {
    return { answer: HELP, checked: 0, filterDescription: 'No database query was run', filter: null, mode: 'rules' };
  }
  const tickets = queryTickets(parsed.filter);
  return {
    answer: composeAnswer(tickets, parsed),
    checked: tickets.length,
    filterDescription: describeFilter(parsed.filter),
    filter: parsed.filter,
    mode: 'rules',
  };
}

export async function answerChat(message: string, history: ChatTurn[], userId: number): Promise<ChatResponse> {
  if (llmProvider()) {
    try {
      const me = listUsers().find((u) => u.id === userId);
      const res = await runLlm(message, history, me ?? null);
      if (res) return res;
    } catch (err) {
      console.warn('[chat] LLM failed, falling back to deterministic parser:', (err as Error).message);
    }
  }
  return answerWithRules(message, userId);
}
