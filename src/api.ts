import type {
  AutoAssignResult, Category, DuplicateMatch, ChatResponse, Cluster, ClusterActionResult, Customer, Severity, Stats,
  Status, Ticket, TicketDetail, User,
} from '../shared/types';

const TOKEN_KEY = 'session';
export const session = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

let onUnauthorized: () => void = () => {};
/** Called when the server rejects the session (expired, signed out elsewhere); the app returns to login. */
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = session.get();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/auth/login') {
    session.clear();
    onUnauthorized();
    throw new Error('Your session has ended. Please sign in again.');
  }
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}
const post = <T,>(path: string, body: unknown = {}, method = 'POST') =>
  request<T>(path, { method, body: JSON.stringify(body) });

export interface TicketQuery {
  view: string; search: string; unresolved: boolean;
  status: string; severity: string; customerId: string; cluster: string;
}

export interface PriorityPreview { score: number; reasons: string[]; slaDeadline: string; tier: string }

// The acting user is never sent: the server derives it from the session token.
export const api = {
  login: (email: string, password: string) => post<{ token: string; user: User }>('/auth/login', { email, password }),
  demoAccounts: () => request<User[]>('/auth/demo'),
  me: () => request<User>('/auth/me'),
  logout: () => post<{ ok: true }>('/auth/logout'),
  bootstrap: () => request<{ customers: Customer[]; aiProvider: string | null }>('/bootstrap'),
  tickets: (q: TicketQuery) => {
    const p = new URLSearchParams({ view: q.view, unresolved: String(q.unresolved) });
    if (q.search) p.set('search', q.search);
    if (q.status) p.set('status', q.status);
    if (q.severity) p.set('severity', q.severity);
    if (q.customerId) p.set('customerId', q.customerId);
    if (q.cluster) p.set('cluster', q.cluster);
    return request<Ticket[]>(`/tickets?${p}`);
  },
  ticket: (ref: string | number) => request<TicketDetail>(`/tickets/${encodeURIComponent(ref)}`),
  findDuplicates: (b: { title: string; description: string; customerId: number }) =>
    post<DuplicateMatch[]>('/tickets/duplicates', b),
  ticketDuplicates: (ref: string | number) => request<DuplicateMatch[]>(`/tickets/${encodeURIComponent(ref)}/duplicates`),
  stats: () => request<Stats>('/stats'),
  clusters: () => request<Cluster[]>('/clusters'),
  createTicket: (b: { title: string; description: string; category: Category; severity: Severity; customerId: number }) =>
    post<Ticket>('/tickets', b),
  preview: (b: { customerId: number; category: Category; severity: Severity }) =>
    post<PriorityPreview>('/priority-preview', b),
  setStatus: (id: number, status: Status) => post<Ticket>(`/tickets/${id}/status`, { status }, 'PATCH'),
  claim: (id: number) => post<Ticket>(`/tickets/${id}/claim`),
  escalate: (id: number) => post<Ticket>(`/tickets/${id}/escalate`),
  addNote: (id: number, note: string) => post<{ ok: true }>(`/tickets/${id}/notes`, { note }),
  autoAssign: (id?: number) => post<AutoAssignResult>(id ? `/tickets/${id}/auto-assign` : '/tickets/auto-assign'),
  clusterAction: (tag: string, action: 'ESCALATE' | 'RESOLVE', note: string) =>
    post<ClusterActionResult>(`/clusters/${encodeURIComponent(tag)}`, { action, note }, 'PATCH'),
  chat: (message: string, history: { role: string; content: string }[]) =>
    post<ChatResponse>('/chat', { message, history }),
};
