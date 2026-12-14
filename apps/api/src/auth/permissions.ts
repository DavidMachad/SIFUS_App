import type { UserRole } from '@prisma/client';

/**
 * Matriz de permisos por rol: ÚNICA fuente de verdad. El servidor la aplica en
 * cada ruta; el panel solo la usa para mostrar u ocultar opciones.
 * Ningún permiso da acceso a datos personales (PII): eso solo ocurre por
 * re-identificación auditada en la bóveda (IdentityVaultService.reidentify).
 */
export const PERMISSIONS = {
  'player.app': 'Usar la app de jugador (su propio personaje)',
  'panel.access': 'Entrar al panel del equipo',
  'participants.view': 'Ver participantes (código seudónimo y apodo, sin datos personales)',
  'assessments.record': 'Registrar mediciones presenciales',
  'aggregates.view': 'Ver datos agregados (grupos de menos de 5 se ocultan)',
  'roles.manage': 'Cambiar el rol de los usuarios',
  'staff.create': 'Crear cuentas del equipo',
  'permissions.view': 'Ver la matriz de permisos',
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  PARTICIPANT: ['player.app'],
  EVALUATOR: ['panel.access', 'participants.view', 'assessments.record', 'permissions.view'],
  RESEARCHER: ['panel.access', 'aggregates.view', 'permissions.view'],
  ADMIN: ['panel.access', 'participants.view', 'aggregates.view', 'roles.manage', 'staff.create', 'permissions.view'],
};

export const ROLE_LABELS: Record<UserRole, string> = {
  PARTICIPANT: 'Participante',
  EVALUATOR: 'Evaluador',
  RESEARCHER: 'Investigador',
  ADMIN: 'Administrador',
};

/** Roles que pueden tener cuenta con contraseña (los participantes juegan sin ella). */
export const STAFF_ROLES = ['EVALUATOR', 'RESEARCHER', 'ADMIN'] as const satisfies readonly UserRole[];

export const can = (role: UserRole, permission: Permission) => ROLE_PERMISSIONS[role].includes(permission);
export const permissionsOf = (role: UserRole): Permission[] => [...ROLE_PERMISSIONS[role]];
