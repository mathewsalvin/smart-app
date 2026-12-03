import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_PASSWORD, demoEmail, hashPassword } from './password.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH ?? path.join(here, '..', 'support.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('ENTERPRISE','GROWTH','STANDARD')),
  arr INTEGER NOT NULL,
  contactEmail TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('AGENT','TEAM_LEAD')),
  avatar TEXT NOT NULL,
  email TEXT,
  passwordHash TEXT
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticketNumber TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('OUTAGE','SECURITY','BILLING','BUG','FEATURE_REQUEST')),
  severity TEXT NOT NULL CHECK (severity IN ('CRITICAL','HIGH','MEDIUM','LOW')),
  status TEXT NOT NULL CHECK (status IN ('OPEN','IN_PROGRESS','WAITING_ON_CUSTOMER','ESCALATED','RESOLVED','CLOSED')),
  priorityScore INTEGER NOT NULL CHECK (priorityScore BETWEEN 0 AND 100),
  priorityReasons TEXT NOT NULL DEFAULT '[]',
  clusterTag TEXT,
  slaDeadline TEXT NOT NULL,
  slaPausedAt TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  resolvedAt TEXT,
  customerId INTEGER NOT NULL REFERENCES customers(id),
  assigneeId INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  tokenHash TEXT PRIMARY KEY,
  userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  createdAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticketId INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actorName TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('CREATED','STATUS_CHANGED','ESCALATED','ASSIGNED','NOTE_ADDED')),
  note TEXT NOT NULL,
  createdAt TEXT NOT NULL
);

-- The audit trail is append-only: history can never be edited or removed.
CREATE TRIGGER IF NOT EXISTS ticket_activities_no_update
BEFORE UPDATE ON ticket_activities
BEGIN SELECT RAISE(ABORT, 'ticket_activities is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ticket_activities_no_delete
BEFORE DELETE ON ticket_activities
BEGIN SELECT RAISE(ABORT, 'ticket_activities is append-only'); END;

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_customer ON tickets(customerId);
CREATE INDEX IF NOT EXISTS idx_activities_ticket ON ticket_activities(ticketId);
`);

// ---------- migrations (safe to run on every start; upgrades an existing support.db in place) ----------
const hasColumn = (table: string, col: string) =>
  (db.pragma(`table_info(${table})`) as { name: string }[]).some((c) => c.name === col);
const addColumn = (table: string, col: string, ddl: string) => {
  if (!hasColumn(table, col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
};

addColumn('users', 'email', 'TEXT');
addColumn('users', 'passwordHash', 'TEXT');
addColumn('tickets', 'slaPausedAt', 'TEXT');

db.transaction(() => {
  const users = db.prepare('SELECT id, name, email, passwordHash FROM users').all() as
    { id: number; name: string; email: string | null; passwordHash: string | null }[];
  const setEmail = db.prepare('UPDATE users SET email = ? WHERE id = ?');
  const setHash = db.prepare('UPDATE users SET passwordHash = ? WHERE id = ?');
  for (const u of users) {
    if (!u.email) setEmail.run(demoEmail(u.name), u.id);
    if (!u.passwordHash) setHash.run(hashPassword(DEMO_PASSWORD), u.id);
  }
  // Tickets already waiting on a customer have their SLA clock stopped since their last update.
  db.exec(`UPDATE tickets SET slaPausedAt = updatedAt WHERE status = 'WAITING_ON_CUSTOMER' AND slaPausedAt IS NULL`);
})();

db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email)');
