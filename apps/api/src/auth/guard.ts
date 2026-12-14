import type { UserRole } from '@prisma/client';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { can, type Permission } from './permissions';

export interface StaffAuth {
  userId: string;
  role: UserRole;
}

declare module 'fastify' {
  interface FastifyRequest {
    staff?: StaffAuth;
  }
}

function bearer(req: FastifyRequest): string | null {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

/**
 * Exige sesión del equipo y el permiso indicado. El rol se lee de la base en
 * CADA petición: un cambio de rol aplica de inmediato, sin esperar a que
 * venza el token.
 */
export function requirePermission(permission: Permission): preHandlerAsyncHookHandler {
  return async function (this: unknown, req: FastifyRequest, reply: FastifyReply) {
    const { staffSessions, db } = req.server.services;
    const token = bearer(req);
    const userId = token ? staffSessions.verify(token) : null;
    if (!userId) return reply.code(401).send({ error: 'Inicia sesión para continuar' });
    const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (!user) return reply.code(401).send({ error: 'Tu cuenta ya no existe' });
    if (!can(user.role, permission)) return reply.code(403).send({ error: 'Tu rol no tiene permiso para esto' });
    req.staff = { userId, role: user.role };
  };
}
