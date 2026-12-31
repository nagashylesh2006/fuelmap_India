import type { Request, Response, NextFunction } from 'express';
import { verifyJwt, type JwtPayload } from '../utils/crypto.js';
import { getDb } from '../db/connection.js';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  fleetOrgId: string | null;
  operatorId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function extractToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

function loadUser(payload: JwtPayload): AuthUser | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.full_name, u.is_active, u.fleet_org_id, u.operator_id, r.slug as role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`
    )
    .get(payload.sub) as
    | {
        id: string;
        email: string;
        full_name: string;
        is_active: number;
        fleet_org_id: string | null;
        operator_id: string | null;
        role: string;
      }
    | undefined;
  if (!row || !row.is_active) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    fleetOrgId: row.fleet_org_id,
    operatorId: row.operator_id,
  };
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (token) {
    const payload = verifyJwt(token);
    if (payload) {
      const user = loadUser(payload);
      if (user) req.user = user;
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyJwt(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  const user = loadUser(payload);
  if (!user) {
    res.status(401).json({ error: 'User account not found or inactive' });
    return;
  }
  req.user = user;
  next();
}

export function requireRoles(...allowed: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowed.includes(req.user.role)) {
      res.status(403).json({
        error: 'Forbidden: insufficient role permissions',
        requiredRoles: allowed,
        currentRole: req.user.role,
      });
      return;
    }
    next();
  };
}
