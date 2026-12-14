/** Cliente del servidor SIFUS para el panel del equipo. */

export type Role = 'PARTICIPANT' | 'EVALUATOR' | 'RESEARCHER' | 'ADMIN';
export type Permission =
  | 'player.app' | 'panel.access' | 'participants.view' | 'assessments.record'
  | 'aggregates.view' | 'roles.manage' | 'staff.create' | 'permissions.view';

export const ROLES: Role[] = ['PARTICIPANT', 'EVALUATOR', 'RESEARCHER', 'ADMIN'];
export const STAFF_ROLES: Role[] = ['EVALUATOR', 'RESEARCHER', 'ADMIN'];
export const ROLE_LABELS: Record<Role, string> = {
  PARTICIPANT: 'Participante',
  EVALUATOR: 'Evaluador',
  RESEARCHER: 'Investigador',
  ADMIN: 'Administrador',
};

export interface Me {
  id: string;
  role: Role;
  roleLabel: string;
  researchCode: string;
  permissions: Permission[];
}

export interface UserRow {
  id: string;
  researchCode: string;
  role: Role;
  displayName: string | null;
  createdAt: string;
  hasLogin?: boolean;
}

export interface UserPage {
  items: UserRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PermissionMatrix {
  permissions: { key: Permission; label: string }[];
  roles: { role: Role; label: string; permissions: Permission[] }[];
}

export interface Stats {
  minCell: number;
  usersByRole: Partial<Record<Role, number | null>>;
  participantsBySetting: Record<string, number | null>;
  participantsByArchetype: Record<string, number | null>;
  onboardingCompleted: number | null;
}

export interface RoleChange {
  fromRole: Role;
  toRole: Role;
  changedAt: string;
  actor: { researchCode: string };
}

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const TOKEN_KEY = 'sifus.admin.token';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** El token vive en sessionStorage: se borra al cerrar la pestaña. */
export const session = {
  get(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string) {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* sin almacenamiento: la sesión dura lo que la página */
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* nada que borrar */
    }
  },
};

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = session.get();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('No pudimos conectarnos con el servidor. ¿Está encendido?', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401 && path !== '/auth/login') {
    session.clear();
    onUnauthorized();
  }
  if (!res.ok) throw new ApiError(data.error ?? `Error ${res.status}`, res.status);
  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: { id: string; role: Role }; permissions: Permission[] }>('POST', '/auth/login', { email, password }),
  me: () => request<Me>('GET', '/auth/me'),
  users: (q: { role?: Role; search?: string; page?: number; pageSize?: number }) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') params.set(k, String(v));
    return request<UserPage>('GET', `/admin/users?${params}`);
  },
  changeRole: (id: string, role: Role) => request<{ id: string; role: Role }>('PATCH', `/admin/users/${id}/role`, { role }),
  roleHistory: (id: string) => request<{ items: RoleChange[] }>('GET', `/admin/users/${id}/role-history`),
  createStaff: (input: { email: string; password: string; role: Role; fullName?: string }) =>
    request<{ userId: string; researchCode: string; role: Role }>('POST', '/admin/staff', input),
  permissions: () => request<PermissionMatrix>('GET', '/admin/permissions'),
  stats: () => request<Stats>('GET', '/admin/stats'),
};
