import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getDb } from '../db/index.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string | null;
  role: 'owner' | 'finder' | 'admin';
  preferred_language: string;
  is_verified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function getJwtSecret(): string {
  return process.env.JWT_SECRET || 'dev-findit-ai-jwt-secret-key-2026-secure';
}

export function signAuthToken(user: { id: string; role: string }): string {
  return jwt.sign({ sub: user.id, role: user.role }, getJwtSecret(), { expiresIn: '7d' });
}

export function verifyAuthToken(token: string): { sub: string; role: string } | null {
  try {
    return jwt.verify(token, getJwtSecret()) as { sub: string; role: string };
  } catch {
    return null;
  }
}

async function loadUserFromHeader(req: Request): Promise<AuthUser | null> {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  const payload = verifyAuthToken(auth.slice(7));
  if (!payload?.sub) return null;

  const db = getDb();
  const row = await db.queryOne<{
    id: string;
    name: string;
    email: string | null;
    role: 'owner' | 'finder' | 'admin';
    preferred_language: string;
    is_verified: number | boolean;
    is_suspended: number | boolean;
  }>(
    `SELECT id, name, email, role, preferred_language, is_verified, is_suspended FROM users WHERE id = $1`,
    [payload.sub]
  );
  if (!row || row.is_suspended) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    preferred_language: row.preferred_language || 'en',
    is_verified: Boolean(row.is_verified),
  };
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  req.user = (await loadUserFromHeader(req)) || undefined;
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = await loadUserFromHeader(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(...roles: Array<'owner' | 'finder' | 'admin'>) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action' });
      return;
    }
    next();
  };
}
