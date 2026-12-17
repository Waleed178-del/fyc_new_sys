import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@fyc/shared';
import { fycDb } from '../events/bus.js';

export interface AuthContext {
  actor: string;
  role: UserRole;
  authenticated: boolean;
}

const VALID_ROLES: UserRole[] = [
  'OPS_DISPATCH',
  'CREW_PLANNER',
  'SALES',
  'MAINTENANCE',
  'ADMIN',
  'READONLY_AUDITOR',
];

export function extractAuthContext(req: Request): AuthContext {
  const authHeader = req.headers.authorization ?? '';
  const roleHeader = String(req.headers['x-fyc-role'] ?? '').toUpperCase() as UserRole;
  const actorHeader = String(req.headers['x-fyc-actor'] ?? 'operator@fyc.aero');

  if (authHeader.startsWith('Bearer ') && authHeader.length > 10) {
    const role = VALID_ROLES.includes(roleHeader) ? roleHeader : 'ADMIN';
    return { actor: actorHeader, role, authenticated: true };
  }

  if (VALID_ROLES.includes(roleHeader)) {
    return { actor: actorHeader, role: roleHeader, authenticated: false };
  }

  return { actor: 'anonymous@fyc.aero', role: 'READONLY_AUDITOR', authenticated: false };
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ctx = extractAuthContext(req);
    if (!allowedRoles.includes(ctx.role)) {
      fycDb.appendAudit({
        id: `auth-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: new Date().toISOString(),
        actor: ctx.actor,
        role: ctx.role,
        action: `${req.method} ${req.path}`,
        target: req.path,
        allowed: false,
        reason: `Role ${ctx.role} not in [${allowedRoles.join(', ')}]`,
      });
      res.status(403).json({
        error: `RBAC denied: role ${ctx.role} cannot access ${req.method} ${req.path}`,
      });
      return;
    }
    next();
  };
}
