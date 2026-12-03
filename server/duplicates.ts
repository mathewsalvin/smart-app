import { db } from './db.js';
import type { DuplicateMatch, Severity, Status, Tier } from '../shared/types.js';

/**
 * Duplicate detection: TF-IDF cosine similarity over title + description, no model involved.
 * - Titles count double (they are the most concise statement of the problem).
 * - IDF is computed over all tickets, so words every ticket uses ("customer", "issue") barely count
 *   while distinctive ones ("webhook", "invoice", "sso") dominate.
 * - Same-customer matches get a small boost, but only if the text already overlaps meaningfully.
 */
const LIKELY_AT = 0.55;
const RELATED_AT = 0.35;
const SAME_CUSTOMER_BOOST = 0.1;
const BOOST_REQUIRES = 0.25;
const TITLE_WEIGHT = 2;
const MAX_RESULTS = 5;

const STOPWORDS = new Set((
  'the a an and or but if of to in on at by for with from as is are was were be been being it its this that these those ' +
  'we our us you your they their there here have has had do does did not no can could would should will just also very ' +
  'please need needs want wants get gets got when after before about into over out up than then so too any all ' +
  'some more most other such only own same how what which who whom why able team customer customers issue issues ' +
  'ticket request requests help thanks thank hi hello'
).split(' '));

/** Common phrasings of the same idea map to one term. */
const PHRASES: [RegExp, string][] = [
  [/\b(sign|log)[\s-]?(in|on)\b/g, 'login'],
  [/\bsign(ing)?[\s-]?in\b/g, 'login'],
  [/\b(signin|logon|signon)\b/g, 'login'],
  [/\b(time[\s-]?outs?|timed[\s-]?out|timing[\s-]?out)\b/g, 'timeout'],
  [/\b(unavailable|outage|downtime|down|offline|not working|doesn'?t work|stopped working)\b/g, 'outage'],
  [/\b(charged twice|double[\s-]?charged?|billed twice|duplicate (charge|invoice|payment))\b/g, 'duplicatecharge'],
  [/\bcan'?t|cannot|unable to\b/g, 'fail'],
  [/\bfailing|fails|failed|failure\b/g, 'fail'],
  [/\bcrash(es|ed|ing)?\b/g, 'crash'],
];

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 6 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 5 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function tokenize(text: string): string[] {
  let t = text.toLowerCase();
  for (const [re, to] of PHRASES) t = t.replace(re, ` ${to} `);
  return t
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
    .map(stem);
}

type Vec = Map<string, number>;
function termFreq(title: string, description: string): Vec {
  const v: Vec = new Map();
  for (const w of tokenize(title)) v.set(w, (v.get(w) ?? 0) + TITLE_WEIGHT);
  for (const w of tokenize(description)) v.set(w, (v.get(w) ?? 0) + 1);
  return v;
}

interface Row {
  id: number; ticketNumber: string; title: string; description: string; status: Status; severity: Severity;
  customerId: number; createdAt: string; customerName: string; customerTier: Tier;
}

export interface DuplicateQuery {
  title: string;
  description?: string;
  customerId?: number;
  /** Exclude this ticket (when looking for duplicates of an existing one). */
  excludeId?: number;
}

export function findDuplicates(q: DuplicateQuery): DuplicateMatch[] {
  const query = termFreq(q.title, q.description ?? '');
  if (query.size === 0) return [];

  const rows = db.prepare(`SELECT t.id, t.ticketNumber, t.title, t.description, t.status, t.severity, t.customerId,
      t.createdAt, c.name AS customerName, c.tier AS customerTier
    FROM tickets t JOIN customers c ON c.id = t.customerId`).all() as Row[];
  const docs = rows.map((r) => ({ row: r, tf: termFreq(r.title, r.description) }));

  // Smoothed IDF over the existing tickets plus the query itself.
  const df = new Map<string, number>();
  for (const d of [...docs.map((x) => x.tf), query]) for (const w of d.keys()) df.set(w, (df.get(w) ?? 0) + 1);
  const n = docs.length + 1;
  const idf = (w: string) => Math.log(1 + n / (df.get(w) ?? 1));
  const weigh = (tf: Vec): Vec => new Map([...tf].map(([w, f]) => [w, (1 + Math.log(f)) * idf(w)]));
  const norm = (v: Vec) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0));

  const qv = weigh(query);
  const qn = norm(qv);
  const matches: DuplicateMatch[] = [];

  for (const { row, tf } of docs) {
    if (row.id === q.excludeId) continue;
    const dv = weigh(tf);
    const dn = norm(dv);
    if (!dn) continue;
    let dot = 0;
    const shared: [string, number][] = [];
    for (const [w, x] of qv) {
      const y = dv.get(w);
      if (y) { dot += x * y; shared.push([w, x * y]); }
    }
    let score = dot / (qn * dn);
    const sameCustomer = q.customerId !== undefined && row.customerId === q.customerId;
    if (sameCustomer && score >= BOOST_REQUIRES) score = Math.min(1, score + SAME_CUSTOMER_BOOST);
    if (score < RELATED_AT) continue;
    matches.push({
      id: row.id, ticketNumber: row.ticketNumber, title: row.title, status: row.status, severity: row.severity,
      customerName: row.customerName, customerTier: row.customerTier, createdAt: row.createdAt,
      similarity: Math.round(score * 100), level: score >= LIKELY_AT ? 'LIKELY' : 'RELATED', sameCustomer,
      sharedTerms: shared.sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w),
    });
  }
  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, MAX_RESULTS);
}
