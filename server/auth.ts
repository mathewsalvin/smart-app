import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.js';
import { hashToken, verifyPassword } from './password.js';
import type { User } from '../shared/types.js';

const SESSION_TTL_MS = 7 * 24 * 3_600_000;
const USER_COLS = 'u.id, u.name, u.role, u.avatar, u.email';
// Verified against when the email is unknown so response time does not reveal which emails exist.
const DUMMY_HASH = 'scrypt$00000000000000000000000000000000$' + '0'.repeat(64);

export function login(email: string, password: string): { token: string; user: User } | null {
  const row = db.prepare(`SELECT ${USER_COLS}, u.passwordHash FROM users u WHERE LOWER(u.email) = LOWER(?)`)
    .get(email.trim()) as (User & { passwordHash: string | null }) | undefined;
  const ok = verifyPassword(password, row?.passwordHash ?? DUMMY_HASH);
  if (!row || !ok) return null;
  const { passwordHash: _omit, ...user } = row;
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE createdAt < ?').run(new Date(Date.now() - SESSION_TTL_MS).toISOString());
  db.prepare('INSERT INTO sessions (tokenHash, userId, createdAt) VALUES (?,?,?)')
    .run(hashToken(token), user.id, new Date().toISOString());
  return { token, user };
}

export function userFromToken(token: string): User | null {
  const row = db.prepare(`SELECT ${USER_COLS}, s.createdAt AS sessionCreatedAt FROM sessions s
    JOIN users u ON u.id = s.userId WHERE s.tokenHash = ?`).get(hashToken(token)) as
    (User & { sessionCreatedAt: string }) | undefined;
  if (!row || Date.now() - new Date(row.sessionCreatedAt).getTime() > SESSION_TTL_MS) return null;
  const { sessionCreatedAt: _omit, ...user } = row;
  return user;
}

export function logout(token: string): void {
  db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(hashToken(token));
}

export const bearer = (req: Request): string | null => req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1] ?? null;

/** Gate for every /api route registered after it. The acting user always comes from the session, never the body. */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = bearer(req);
  const user = token ? userFromToken(token) : null;
  if (!user) return res.status(401).json({ error: 'Please sign in' });
  res.locals.user = user;
  next();
}

export const currentUser = (res: Response) => res.locals.user as User;
