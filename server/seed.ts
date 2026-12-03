import { db } from './db.js';
import { computePriority } from './priority.js';
import { DEMO_PASSWORD, demoEmail, hashPassword } from './password.js';
import type { ActivityAction, Category, Severity, Status } from '../shared/types.js';

const HOUR = 3_600_000;

const CUSTOMERS = [
  ['Acme Global Corp', 'ENTERPRISE', 2_400_000, 'it-ops@acmeglobal.example'],
  ['FinTech Nexus', 'ENTERPRISE', 1_800_000, 'platform@fintechnexus.example'],
  ['EuroHealth Systems', 'ENTERPRISE', 3_100_000, 'support@eurohealth.example'],
  ['Brightpath Logistics', 'GROWTH', 420_000, 'ops@brightpath.example'],
  ['Nimbus Retail', 'GROWTH', 310_000, 'tech@nimbusretail.example'],
  ['Pixel & Pine Studio', 'STANDARD', 38_000, 'hello@pixelpine.example'],
] as const;

const USERS = [
  ['Priya Nair', 'AGENT', 'PN'],
  ['Marcus Chen', 'AGENT', 'MC'],
  ['Sofia Alvarez', 'AGENT', 'SA'],
  ['Jordan Blake', 'TEAM_LEAD', 'JB'],
] as const;

interface Seed {
  title: string;
  description: string;
  category: Category;
  severity: Severity;
  status: Status;
  customer: number; // index into CUSTOMERS
  assignee: number | null; // index into USERS
  createdAgo: number; // hours
  slaIn: number; // hours from now (negative = breached)
  updatedAgo: number; // hours
  cluster?: string;
}

const T: Seed[] = [
  { title: 'SSO login timeouts for all users', description: 'Every employee gets a gateway timeout when signing in through SAML SSO. Started about 5 hours ago; no one can reach the platform.', category: 'OUTAGE', severity: 'CRITICAL', status: 'ESCALATED', customer: 0, assignee: 0, createdAgo: 5, slaIn: -1, updatedAgo: 1, cluster: 'sso-login-timeout' },
  { title: 'Okta SAML sessions expire immediately', description: 'After authenticating with Okta, sessions drop within seconds and users loop back to the login page.', category: 'OUTAGE', severity: 'CRITICAL', status: 'IN_PROGRESS', customer: 1, assignee: 1, createdAgo: 4, slaIn: 1.5, updatedAgo: 0.5, cluster: 'sso-login-timeout' },
  { title: 'Staff cannot sign in via SSO', description: 'Clinicians report an endless spinner on the SSO redirect. Shift handover is blocked.', category: 'OUTAGE', severity: 'HIGH', status: 'OPEN', customer: 2, assignee: null, createdAgo: 3, slaIn: 1, updatedAgo: 3, cluster: 'sso-login-timeout' },
  { title: 'Suspicious API key usage from unknown IP', description: 'Our monitoring shows a production API key being used from an IP range we do not recognise. Please advise immediately.', category: 'SECURITY', severity: 'CRITICAL', status: 'OPEN', customer: 1, assignee: null, createdAgo: 2, slaIn: 1.8, updatedAgo: 2 },
  { title: 'Duplicate invoice charged for Q3', description: 'We were billed twice for the Q3 platform fee ($148,000 each). Finance needs a credit note.', category: 'BILLING', severity: 'HIGH', status: 'IN_PROGRESS', customer: 0, assignee: 2, createdAgo: 20, slaIn: 5, updatedAgo: 4 },
  { title: 'CSV export drops rows over 10k', description: 'Exporting reports larger than 10,000 rows silently truncates the file.', category: 'BUG', severity: 'MEDIUM', status: 'OPEN', customer: 3, assignee: 1, createdAgo: 30, slaIn: 10, updatedAgo: 12 },
  { title: 'Feature request: dark mode', description: 'Our designers would love a dark theme for the dashboard.', category: 'FEATURE_REQUEST', severity: 'LOW', status: 'OPEN', customer: 5, assignee: null, createdAgo: 60, slaIn: 40, updatedAgo: 60 },
  { title: 'Webhook deliveries failing intermittently', description: 'About 15% of webhook calls to our endpoint return 502. We asked for delivery logs and sent a test endpoint.', category: 'BUG', severity: 'HIGH', status: 'WAITING_ON_CUSTOMER', customer: 4, assignee: 2, createdAgo: 100, slaIn: 12, updatedAgo: 72 },
  { title: 'Dashboard slow to load', description: 'Home dashboard takes 20+ seconds. Waiting on HAR file from customer.', category: 'BUG', severity: 'MEDIUM', status: 'WAITING_ON_CUSTOMER', customer: 3, assignee: 0, createdAgo: 120, slaIn: -20, updatedAgo: 55 },
  { title: 'Request for latest SOC 2 report', description: 'Procurement needs our SOC 2 Type II report. Waiting for the customer to sign the NDA.', category: 'SECURITY', severity: 'MEDIUM', status: 'WAITING_ON_CUSTOMER', customer: 2, assignee: 1, createdAgo: 90, slaIn: 20, updatedAgo: 50 },
  { title: 'Refund request for cancelled seats', description: 'We cancelled 40 seats last month but were still charged for them.', category: 'BILLING', severity: 'MEDIUM', status: 'OPEN', customer: 4, assignee: null, createdAgo: 10, slaIn: 14, updatedAgo: 10 },
  { title: 'MFA reset emails not arriving', description: 'Admins cannot receive MFA reset emails, locking three people out of the admin console.', category: 'SECURITY', severity: 'HIGH', status: 'IN_PROGRESS', customer: 0, assignee: 0, createdAgo: 6, slaIn: 3, updatedAgo: 1 },
  { title: 'Update billing contact', description: 'Please change our billing contact to accounts@pixelpine.example.', category: 'BILLING', severity: 'LOW', status: 'OPEN', customer: 5, assignee: null, createdAgo: 8, slaIn: 60, updatedAgo: 8 },
  { title: 'Bulk import timing out', description: 'Importing 200k patient-record rows fails after 60 seconds with a 504.', category: 'BUG', severity: 'HIGH', status: 'ESCALATED', customer: 2, assignee: 2, createdAgo: 28, slaIn: -3, updatedAgo: 6 },
  { title: 'API rate-limit increase request', description: 'We expect 3x traffic during Black Friday and need higher limits. Waiting for traffic forecast.', category: 'FEATURE_REQUEST', severity: 'MEDIUM', status: 'WAITING_ON_CUSTOMER', customer: 1, assignee: 1, createdAgo: 30, slaIn: 8, updatedAgo: 20 },
  { title: 'Report scheduler skips weekends', description: 'Scheduled reports set to "daily" do not run on Saturdays or Sundays.', category: 'BUG', severity: 'LOW', status: 'OPEN', customer: 3, assignee: 0, createdAgo: 48, slaIn: 20, updatedAgo: 30 },
  { title: 'EU data residency option', description: 'Legal requires our data to be stored in the EU region only. Need timeline.', category: 'FEATURE_REQUEST', severity: 'HIGH', status: 'OPEN', customer: 2, assignee: null, createdAgo: 12, slaIn: 5, updatedAgo: 12 },
  { title: 'Mobile app crashes on launch (iOS 18)', description: 'After updating to iOS 18 the app crashes at startup for all field staff.', category: 'BUG', severity: 'CRITICAL', status: 'IN_PROGRESS', customer: 4, assignee: 2, createdAgo: 3, slaIn: 5, updatedAgo: 1 },
  { title: 'Audit log export missing events', description: 'Audit export for last week is missing ~200 login events our auditors expect.', category: 'BUG', severity: 'MEDIUM', status: 'IN_PROGRESS', customer: 0, assignee: 1, createdAgo: 26, slaIn: 4, updatedAgo: 3 },
  { title: 'Tax ID missing on invoices', description: 'Our VAT number is not shown on invoices.', category: 'BILLING', severity: 'LOW', status: 'RESOLVED', customer: 3, assignee: 0, createdAgo: 70, slaIn: 2, updatedAgo: 20 },
  { title: 'Password reset link expired', description: 'Reset links expire before users can click them.', category: 'BUG', severity: 'MEDIUM', status: 'RESOLVED', customer: 5, assignee: 2, createdAgo: 50, slaIn: -10, updatedAgo: 30 },
  { title: 'Search returns stale results', description: 'Newly created records take minutes to appear in search.', category: 'BUG', severity: 'LOW', status: 'CLOSED', customer: 4, assignee: 1, createdAgo: 200, slaIn: -100, updatedAgo: 120 },
  { title: 'Postmortem request for last month outage', description: 'Please share the root-cause analysis for the March 3 incident.', category: 'OUTAGE', severity: 'MEDIUM', status: 'CLOSED', customer: 1, assignee: 0, createdAgo: 240, slaIn: -150, updatedAgo: 150 },
  { title: 'Annual plan upgrade proration question', description: 'How is proration calculated when upgrading mid-term?', category: 'BILLING', severity: 'MEDIUM', status: 'RESOLVED', customer: 0, assignee: 2, createdAgo: 40, slaIn: -4, updatedAgo: 15 },
];

export function seedIfEmpty(): boolean {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM tickets').get() as { n: number };
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM customers').get() as { c: number };
  if (n > 0 || c > 0) return false;

  const now = Date.now();
  const iso = (hoursAgo: number) => new Date(now - hoursAgo * HOUR).toISOString();

  const tx = db.transaction(() => {
    const insCustomer = db.prepare('INSERT INTO customers (name, tier, arr, contactEmail) VALUES (?,?,?,?)');
    const insUser = db.prepare('INSERT INTO users (name, role, avatar, email, passwordHash) VALUES (?,?,?,?,?)');
    const demoHash = hashPassword(DEMO_PASSWORD);
    const customerIds = CUSTOMERS.map((c) => Number(insCustomer.run(...c).lastInsertRowid));
    const userIds = USERS.map((u) => Number(insUser.run(u[0], u[1], u[2], demoEmail(u[0]), demoHash).lastInsertRowid));

    const insTicket = db.prepare(`
      INSERT INTO tickets (ticketNumber, title, description, category, severity, status, priorityScore,
        priorityReasons, clusterTag, slaDeadline, slaPausedAt, createdAt, updatedAt, resolvedAt, customerId, assigneeId)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const insAct = db.prepare(
      'INSERT INTO ticket_activities (ticketId, actorName, action, note, createdAt) VALUES (?,?,?,?,?)',
    );

    T.forEach((t, i) => {
      const tier = CUSTOMERS[t.customer][1];
      const slaDeadline = new Date(now + t.slaIn * HOUR).toISOString();
      const { score, reasons } = computePriority({ ...t, tier, slaDeadline, now });
      const closed = t.status === 'RESOLVED' || t.status === 'CLOSED';
      const createdAt = iso(t.createdAgo);
      const updatedAt = iso(t.updatedAgo);
      const assigneeName = t.assignee !== null ? USERS[t.assignee][0] : null;

      const id = Number(
        insTicket.run(
          `SUP-${1042 + i}`, t.title, t.description, t.category, t.severity, t.status, score,
          JSON.stringify(reasons), t.cluster ?? null, slaDeadline,
          t.status === 'WAITING_ON_CUSTOMER' ? updatedAt : null, createdAt, updatedAt,
          closed ? updatedAt : null, customerIds[t.customer],
          t.assignee !== null ? userIds[t.assignee] : null,
        ).lastInsertRowid,
      );

      const act = (actor: string, action: ActivityAction, note: string, hoursAgo: number) =>
        insAct.run(id, actor, action, note, iso(Math.max(hoursAgo, t.updatedAgo)));

      act('Customer Portal', 'CREATED', `Ticket created by ${CUSTOMERS[t.customer][0]}`, t.createdAgo);
      if (assigneeName) {
        act(assigneeName, 'ASSIGNED', `Claimed by ${assigneeName}`, t.createdAgo - 0.3);
      }
      if (t.status === 'ESCALATED') {
        act('Jordan Blake', 'ESCALATED', 'Escalated to engineering on-call', t.updatedAgo + 0.5);
      } else if (t.status !== 'OPEN') {
        act(assigneeName ?? 'System', 'STATUS_CHANGED', `Status changed to ${t.status.replace(/_/g, ' ')}${t.status === 'WAITING_ON_CUSTOMER' ? ' · SLA clock paused' : ''}`, t.updatedAgo);
      }
      if (t.status === 'WAITING_ON_CUSTOMER') {
        act(assigneeName ?? 'System', 'NOTE_ADDED', 'Asked the customer for more information; waiting on their reply.', t.updatedAgo);
      }
      if (t.cluster) {
        act('Jordan Blake', 'NOTE_ADDED', 'Linked to shared SSO incident; identity-provider team engaged.', t.updatedAgo);
      }
    });
  });
  tx();
  return true;
}
