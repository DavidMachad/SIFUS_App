import { UserRole } from '@prisma/client';
import type { FastifyError, FastifyInstance } from 'fastify';
import { requirePermission } from '../auth/guard';
import { PERMISSIONS, permissionsOf, ROLE_LABELS, ROLE_PERMISSIONS, STAFF_ROLES, type Permission } from '../auth/permissions';
import { StaffError, type StaffRole } from '../modules/staff/staff.service';

const ROLES = Object.values(UserRole);

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  // Traduce los errores de negocio a respuestas HTTP amables.
  app.setErrorHandler((err: FastifyError | StaffError, _req, reply) => {
    if (err instanceof StaffError) return reply.code(err.statusCode).send({ error: err.message });
    if (err.validation) return reply.code(400).send({ error: 'Revisa los datos enviados', details: err.message });
    reply.log.error(err);
    return reply.code(500).send({ error: 'Algo salió mal. Intenta de nuevo.' });
  });

  /** Inicio de sesión del equipo. Mismo mensaje si falla el correo o la contraseña. */
  app.post<{ Body: { email: string; password: string } }>('/auth/login', {
    schema: {
      body: {
        type: 'object',
        required: ['email', 'password'],
        additionalProperties: false,
        properties: { email: { type: 'string', format: 'email', maxLength: 254 }, password: { type: 'string', minLength: 1, maxLength: 200 } },
      },
    },
  }, async (req, reply) => {
    const { staff, staffSessions, loginLimiter } = app.services;
    const key = `${req.body.email.trim().toLowerCase()}|${req.ip}`;
    const wait = loginLimiter.retryAfter(key);
    if (wait > 0) {
      return reply.code(429).header('retry-after', Math.ceil(wait / 1000)).send({ error: `Demasiados intentos. Espera ${Math.ceil(wait / 60000)} minutos.` });
    }
    const result = await staff.login(req.body.email, req.body.password);
    if (!result) {
      loginLimiter.fail(key);
      return reply.code(401).send({ error: 'Correo o contraseña incorrectos' });
    }
    loginLimiter.succeed(key);
    return { token: staffSessions.issue(result.userId), user: { id: result.userId, role: result.role }, permissions: permissionsOf(result.role) };
  });

  /** Quién soy y qué puedo hacer (el panel arma su menú con esto). */
  app.get('/auth/me', { preHandler: requirePermission('panel.access') }, async (req) => {
    const user = await app.services.db.user.findUniqueOrThrow({ where: { id: req.staff!.userId }, select: { researchCode: true } });
    return { id: req.staff!.userId, role: req.staff!.role, roleLabel: ROLE_LABELS[req.staff!.role], researchCode: user.researchCode, permissions: permissionsOf(req.staff!.role) };
  });

  app.get('/admin/permissions', { preHandler: requirePermission('permissions.view') }, async () => ({
    permissions: Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label })),
    roles: ROLES.map((role) => ({ role, label: ROLE_LABELS[role], permissions: ROLE_PERMISSIONS[role] as readonly Permission[] })),
  }));

  app.get<{ Querystring: { role?: UserRole; search?: string; page: number; pageSize: number } }>('/admin/users', {
    preHandler: requirePermission('participants.view'),
    schema: {
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          role: { type: 'string', enum: ROLES },
          search: { type: 'string', maxLength: 60 },
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 25 },
        },
      },
    },
  }, async (req) => app.services.staff.listUsers(req.staff!.role, req.query));

  app.patch<{ Params: { id: string }; Body: { role: UserRole } }>('/admin/users/:id/role', {
    preHandler: requirePermission('roles.manage'),
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } },
      body: { type: 'object', required: ['role'], additionalProperties: false, properties: { role: { type: 'string', enum: ROLES } } },
    },
  }, async (req) => {
    const result = await app.services.staff.changeRole(req.staff!.userId, req.params.id, req.body.role);
    req.log.info({ actor: req.staff!.userId, target: req.params.id, role: result.role }, 'cambio de rol');
    return result;
  });

  app.get<{ Params: { id: string } }>('/admin/users/:id/role-history', {
    preHandler: requirePermission('roles.manage'),
    schema: { params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } } },
  }, async (req) => ({ items: await app.services.staff.roleHistory(req.params.id) }));

  app.post<{ Body: { email: string; password: string; role: StaffRole; fullName?: string } }>('/admin/staff', {
    preHandler: requirePermission('staff.create'),
    schema: {
      body: {
        type: 'object',
        required: ['email', 'password', 'role'],
        additionalProperties: false,
        properties: {
          email: { type: 'string', format: 'email', maxLength: 254 },
          password: { type: 'string', maxLength: 200 },
          role: { type: 'string', enum: [...STAFF_ROLES] },
          fullName: { type: 'string', minLength: 1, maxLength: 200 },
        },
      },
    },
  }, async (req, reply) => reply.code(201).send(await app.services.staff.createAccount(req.body)));

  app.get('/admin/stats', { preHandler: requirePermission('aggregates.view') }, async () => app.services.staff.stats());
}
