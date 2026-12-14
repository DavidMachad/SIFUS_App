import type { Prisma, PrismaClient, UserRole } from '@prisma/client';
import { can, STAFF_ROLES } from '../../auth/permissions';
import { DUMMY_HASH, hashPassword, passwordProblem, verifyPassword } from '../../security/password';
import { newResearchCode } from '../../shared/researchCode';
import type { IdentityVaultService } from '../identity/identityVault.service';

export class StaffError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

export type StaffRole = (typeof STAFF_ROLES)[number];

export interface UserListItem {
  id: string;
  researchCode: string;
  role: UserRole;
  displayName: string | null;
  createdAt: Date;
  /** Solo para quien gestiona roles: si la cuenta puede iniciar sesión. */
  hasLogin?: boolean;
}

/** Grupos con menos de 5 personas se ocultan (riesgo de re-identificación). */
export const MIN_CELL = 5;
const suppress = (n: number) => (n >= MIN_CELL ? n : null);

/**
 * Supresión primaria (celdas < 5) y SECUNDARIA: si en un desglose queda
 * exactamente una celda oculta, se oculta también la siguiente más pequeña.
 * Si no, la oculta se deduce restando las visibles del total publicado.
 */
export function suppressBreakdown<K extends string>(counts: Record<K, number>): Record<K, number | null> {
  const out = Object.fromEntries(Object.entries<number>(counts).map(([k, n]) => [k, suppress(n)])) as Record<K, number | null>;
  const hidden = Object.values(out).filter((n) => n === null).length;
  if (hidden === 1) {
    const visible = (Object.entries(out) as [K, number | null][]).filter(([, n]) => n !== null).sort((a, b) => a[1]! - b[1]!);
    if (visible[0]) out[visible[0][0]] = null;
  }
  return out;
}

/**
 * Cuentas del equipo y gestión de roles. El rol vive en la base de salud
 * (users.role); el correo y la contraseña, en la bóveda de identidad.
 */
export class StaffService {
  constructor(private readonly db: PrismaClient, private readonly vault: IdentityVaultService) {}

  /** Devuelve el userId si el correo y la contraseña coinciden; si no, null (sin decir cuál falló). */
  async login(email: string, password: string): Promise<{ userId: string; role: UserRole } | null> {
    const creds = await this.vault.credentialsByEmail(email);
    // Se verifica siempre (con un hash de relleno si no hay cuenta) para no revelar qué correos existen.
    const ok = await verifyPassword(password, creds?.passwordHash ?? DUMMY_HASH);
    if (!creds || !ok) return null;
    const user = await this.db.user.findUnique({ where: { id: creds.subjectId }, select: { role: true } });
    return user ? { userId: creds.subjectId, role: user.role } : null;
  }

  async createAccount(input: { email: string; password: string; role: StaffRole; fullName?: string }): Promise<{ userId: string; researchCode: string; role: StaffRole }> {
    const problem = passwordProblem(input.password);
    if (problem) throw new StaffError(problem, 400);
    if (!STAFF_ROLES.includes(input.role)) throw new StaffError('Rol no válido para una cuenta del equipo', 400);
    if (await this.vault.findSubjectByEmail(input.email)) throw new StaffError('Ese correo ya tiene una cuenta', 409);

    const userId = await this.vault.register({ email: input.email, fullName: input.fullName, passwordHash: await hashPassword(input.password) });
    try {
      const researchCode = newResearchCode('STAFF');
      await this.db.user.create({ data: { id: userId, researchCode, role: input.role } });
      return { userId, researchCode, role: input.role };
    } catch (err) {
      await this.vault.discard(userId).catch(() => undefined);
      throw err;
    }
  }

  /**
   * Lista paginada. Quien solo puede ver participantes (evaluador) no ve al
   * equipo; quien gestiona roles ve a todos y si pueden iniciar sesión.
   */
  async listUsers(viewerRole: UserRole, q: { role?: UserRole; search?: string; page: number; pageSize: number }) {
    const manages = can(viewerRole, 'roles.manage');
    const role = manages ? q.role : 'PARTICIPANT';
    const search = q.search?.trim();
    const where: Prisma.UserWhereInput = {
      ...(role ? { role } : {}),
      ...(search
        ? { OR: [{ researchCode: { contains: search, mode: 'insensitive' } }, { profile: { displayName: { contains: search, mode: 'insensitive' } } }] }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        select: { id: true, researchCode: true, role: true, createdAt: true, profile: { select: { displayName: true } } },
      }),
    ]);
    const withLogin = manages ? await this.vault.withLogin(rows.map((r) => r.id)) : null;
    const items: UserListItem[] = rows.map((r) => ({
      id: r.id,
      researchCode: r.researchCode,
      role: r.role,
      displayName: r.profile?.displayName ?? null,
      createdAt: r.createdAt,
      ...(withLogin ? { hasLogin: withLogin.has(r.id) } : {}),
    }));
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  /** Cambia el rol y lo deja en la bitácora. Nadie cambia su propio rol ni deja el sistema sin administradores. */
  async changeRole(actorId: string, userId: string, toRole: UserRole): Promise<{ id: string; role: UserRole }> {
    if (actorId === userId) throw new StaffError('No puedes cambiar tu propio rol', 403);
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
      if (!user) throw new StaffError('Usuario no encontrado', 404);
      if (user.role === toRole) return { id: userId, role: toRole };
      if (user.role === 'ADMIN' && (await tx.user.count({ where: { role: 'ADMIN' } })) <= 1) {
        throw new StaffError('Debe quedar al menos un administrador', 409);
      }
      await tx.user.update({ where: { id: userId }, data: { role: toRole } });
      await tx.roleChangeLog.create({ data: { userId, fromRole: user.role, toRole, changedBy: actorId } });
      return { id: userId, role: toRole };
    }, { isolationLevel: 'Serializable' });
  }

  async roleHistory(userId: string) {
    return this.db.roleChangeLog.findMany({
      where: { userId },
      orderBy: { changedAt: 'desc' },
      take: 50,
      select: { fromRole: true, toRole: true, changedAt: true, actor: { select: { researchCode: true } } },
    });
  }

  /** Conteos agregados, con supresión de celdas pequeñas (null = menos de 5). */
  async stats() {
    const [byRole, bySetting, byArchetype, onboarded] = await Promise.all([
      this.db.user.groupBy({ by: ['role'], _count: true }),
      this.db.playerProfile.groupBy({ by: ['setting'], where: { user: { role: 'PARTICIPANT' } }, _count: true }),
      this.db.playerProfile.groupBy({ by: ['archetype'], where: { user: { role: 'PARTICIPANT' } }, _count: true }),
      this.db.playerProfile.count({ where: { user: { role: 'PARTICIPANT' }, onboardingCompletedAt: { not: null } } }),
    ]);
    return {
      minCell: MIN_CELL,
      usersByRole: suppressBreakdown(Object.fromEntries(byRole.map((g) => [g.role, g._count]))),
      participantsBySetting: suppressBreakdown(Object.fromEntries(bySetting.map((g) => [g.setting, g._count]))),
      participantsByArchetype: suppressBreakdown(Object.fromEntries(byArchetype.map((g) => [g.archetype, g._count]))),
      onboardingCompleted: suppress(onboarded),
    };
  }
}
