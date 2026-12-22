import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getPrisma } from '../../lib/db.js';
import { ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { isWorkerInGroupScope } from '../../lib/scope.js';
import type { AuthContext } from '../../lib/types.js';
import { BaseService } from '../../lib/base-service.js';
import { userService } from './service.js';
import { bumpTokenGeneration } from '../auth/service.js';

/**
 * Account deletion from inside the app (App Store guideline 5.1.1(v); owner
 * D2 + D21, 2026-12-20).
 *
 * Filing: any signed-in person, for THEIR OWN account only -- the target is
 * always req.auth.userId and no body field can name another user. Filing
 * deactivates the account at once (is_active false + token_generation bump,
 * which authMiddleware checks on every request), so the person is signed out
 * everywhere and cannot sign in again.
 *
 * Completing: by the existing soft-delete (users.deleteUser), so the account
 * teardown has one implementation. Who may complete it (D21: "the user's
 * manager/RM ... admin can too"):
 *   - a worker's or checker's request: admin, or a manager / regional manager
 *     whose group scope holds the person's employment record (ADR-077);
 *   - a manager's request: admin, or the regional manager of their group;
 *   - a regional manager's or admin's request: admin only.
 * The completer can never be the requester; deleteUser refuses that too.
 */

const OPEN = 'REQUESTED' as const;

export interface DeletionRequestDto {
  id: string;
  status: 'REQUESTED' | 'COMPLETED';
  reason: string | null;
  created_at: string;
  completed_at: string | null;
  user: { id: string; name: string; role: string; email: string };
}

type Row = {
  id: string;
  status: 'REQUESTED' | 'COMPLETED';
  reason: string | null;
  created_at: Date;
  completed_at: Date | null;
  user: { id: string; first_name: string; last_name: string; role: string; email: string };
};

function toDto(r: Row): DeletionRequestDto {
  return {
    id: r.id,
    status: r.status,
    reason: r.reason,
    created_at: r.created_at.toISOString(),
    completed_at: r.completed_at ? r.completed_at.toISOString() : null,
    user: { id: r.user.id, name: `${r.user.first_name} ${r.user.last_name}`.trim(), role: r.user.role.toLowerCase(), email: r.user.email },
  };
}

const USER_SELECT = { id: true, first_name: true, last_name: true, role: true, email: true } as const;

/** May `actor` complete a deletion for a user whose role is `targetRole`? Scope is checked separately. */
function roleMayComplete(actorRole: string, targetRole: string): boolean {
  if (actorRole === 'admin') return true;
  const target = targetRole.toLowerCase();
  if (target === 'worker' || target === 'checker') return actorRole === 'manager' || actorRole === 'regional_manager';
  if (target === 'manager') return actorRole === 'regional_manager';
  return false;
}

async function mayComplete(actor: AuthContext, target: { id: string; role: string }): Promise<boolean> {
  if (actor.userId === target.id) return false;
  if (!roleMayComplete(actor.role, target.role)) return false;
  if (actor.role === 'admin') return true;
  return isWorkerInGroupScope(actor.scope ?? null, target.id);
}

class DeletionRequestService extends BaseService {
  async requestOwnDeletion(actor: AuthContext, reason: string | undefined, ip?: string): Promise<DeletionRequestDto> {
    const prisma = getPrisma();
    const row = await prisma.$transaction(async (tx) => {
      const existing = await tx.accountDeletionRequest.findFirst({
        where: { user_id: actor.userId, status: OPEN },
        select: { id: true, status: true, reason: true, created_at: true, completed_at: true, user: { select: USER_SELECT } },
      });
      // A second tap (or a retry on a flaky connection) must not file twice.
      const req =
        existing ??
        (await tx.accountDeletionRequest.create({
          data: { user_id: actor.userId, reason: reason?.trim() || null },
          select: { id: true, status: true, reason: true, created_at: true, completed_at: true, user: { select: USER_SELECT } },
        }));
      await tx.user.update({ where: { id: actor.userId }, data: { is_active: false } });
      // Through the auth-owned seam (ADR-031 D-4), never a direct increment.
      await bumpTokenGeneration(tx, actor.userId);
      return req;
    });
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'USER', actor.userId, { action: 'deletion_requested', request_id: row.id }, ip);
    return toDto(row as Row);
  }

  async listOpen(actor: AuthContext): Promise<DeletionRequestDto[]> {
    const prisma = getPrisma();
    const rows = (await prisma.accountDeletionRequest.findMany({
      where: { status: OPEN, user: { deleted_at: null } },
      orderBy: { created_at: 'asc' },
      select: { id: true, status: true, reason: true, created_at: true, completed_at: true, user: { select: USER_SELECT } },
    })) as Row[];
    // Small by nature (a handful at a time), so the per-row scope check is
    // the same one completion uses -- the list can never show a request its
    // viewer would then be refused on.
    const visible: Row[] = [];
    for (const r of rows) if (await mayComplete(actor, r.user)) visible.push(r);
    return visible.map(toDto);
  }

  async complete(actor: AuthContext, requestId: string, ip?: string): Promise<DeletionRequestDto> {
    const prisma = getPrisma();
    const row = (await prisma.accountDeletionRequest.findUnique({
      where: { id: requestId },
      select: { id: true, status: true, reason: true, created_at: true, completed_at: true, user: { select: USER_SELECT } },
    })) as Row | null;
    if (!row) throw new NotFoundError('Deletion request not found');
    if (!(await mayComplete(actor, row.user))) throw new ForbiddenError('You cannot complete this deletion request');
    if (row.status !== OPEN) return toDto(row);

    await userService.deleteUser(row.user.id, actor.userId, actor.role, ip, actor.scope ?? null, {
      selfRequestedDeletion: true,
      reason: 'Deleted at the person\'s own request (in-app account deletion)',
    });
    const done = (await prisma.accountDeletionRequest.update({
      where: { id: row.id },
      data: { status: 'COMPLETED', completed_by_id: actor.userId, completed_at: new Date() },
      select: { id: true, status: true, reason: true, created_at: true, completed_at: true, user: { select: USER_SELECT } },
    })) as Row;
    return toDto(done);
  }
}

export const deletionRequestService = new DeletionRequestService();

const FileBody = z.object({ reason: z.string().max(500).optional() }).strip();

export const deletionRequestController = {
  async file(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const parsed = FileBody.safeParse(req.body ?? {});
      if (!parsed.success) throw new ValidationError('Invalid request body');
      const dto = await deletionRequestService.requestOwnDeletion(req.auth, parsed.data.reason, req.ip);
      res.status(201).json({ status: 'success', data: dto });
    } catch (e) {
      next(e);
    }
  },
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.auth) throw new UnauthorizedError();
      res.json({ status: 'success', data: await deletionRequestService.listOpen(req.auth) });
    } catch (e) {
      next(e);
    }
  },
  async complete(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.auth) throw new UnauthorizedError();
      res.json({ status: 'success', data: await deletionRequestService.complete(req.auth, req.params['request_id']!, req.ip) });
    } catch (e) {
      next(e);
    }
  },
};
