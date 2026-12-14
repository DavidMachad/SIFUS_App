import { describe, expect, it } from 'vitest';
import { LoginLimiter } from '../src/auth/loginLimiter';
import { can, PERMISSIONS, ROLE_PERMISSIONS } from '../src/auth/permissions';
import { suppressBreakdown } from '../src/modules/staff/staff.service';
import { hashPassword, passwordProblem, verifyPassword } from '../src/security/password';

describe('contraseñas (scrypt)', () => {
  it('verifica la correcta y rechaza las demás', async () => {
    const hash = await hashPassword('una-clave-larga');
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(hash).not.toContain('una-clave-larga');
    expect(await verifyPassword('una-clave-larga', hash)).toBe(true);
    expect(await verifyPassword('una-clave-largA', hash)).toBe(false);
    expect(await verifyPassword('una-clave-larga', 'basura')).toBe(false);
  });

  it('usa una sal distinta cada vez', async () => {
    expect(await hashPassword('misma-clave-123')).not.toBe(await hashPassword('misma-clave-123'));
  });

  it('exige al menos 10 caracteres', () => {
    expect(passwordProblem('corta')).toMatch(/10 caracteres/);
    expect(passwordProblem('suficientemente-larga')).toBeNull();
  });
});

describe('matriz de permisos', () => {
  it('coincide con el reparto acordado', () => {
    const table = (p: keyof typeof PERMISSIONS) => (['PARTICIPANT', 'EVALUATOR', 'RESEARCHER', 'ADMIN'] as const).map((r) => can(r, p));
    //                                           PARTIC EVALUA INVEST ADMIN
    expect(table('player.app')).toEqual([true, false, false, false]);
    expect(table('panel.access')).toEqual([false, true, true, true]);
    expect(table('participants.view')).toEqual([false, true, false, true]);
    expect(table('assessments.record')).toEqual([false, true, false, false]);
    expect(table('aggregates.view')).toEqual([false, false, true, true]);
    expect(table('roles.manage')).toEqual([false, false, false, true]);
    expect(table('staff.create')).toEqual([false, false, false, true]);
    expect(table('permissions.view')).toEqual([false, true, true, true]);
  });

  it('solo usa permisos que existen', () => {
    for (const perms of Object.values(ROLE_PERMISSIONS)) for (const p of perms) expect(PERMISSIONS).toHaveProperty(p);
  });
});

describe('supresión de celdas pequeñas', () => {
  it('oculta las celdas < 5 y, si queda una sola oculta, también la siguiente más pequeña', () => {
    // Total 12 publicado: con solo SAGE oculto, 12 − 11 = 1 lo revelaría.
    expect(suppressBreakdown({ GUARDIAN: 11, SAGE: 1 })).toEqual({ GUARDIAN: null, SAGE: null });
    expect(suppressBreakdown({ EDUCATIONAL: 6, WORKPLACE: 5, COMMUNITY: 1 })).toEqual({ EDUCATIONAL: 6, WORKPLACE: null, COMMUNITY: null });
    // Dos ya ocultas: no hace falta más.
    expect(suppressBreakdown({ A: 20, B: 3, C: 2 })).toEqual({ A: 20, B: null, C: null });
    expect(suppressBreakdown({ A: 20, B: 9 })).toEqual({ A: 20, B: 9 });
  });
});

describe('LoginLimiter', () => {
  it('bloquea tras 5 fallos y libera al pasar la ventana', () => {
    const l = new LoginLimiter(5, 1000);
    for (let i = 0; i < 4; i++) l.fail('k', 0);
    expect(l.retryAfter('k', 10)).toBe(0);
    l.fail('k', 10);
    expect(l.retryAfter('k', 100)).toBe(900);
    expect(l.retryAfter('otra', 100)).toBe(0);
    expect(l.retryAfter('k', 1000)).toBe(0);
  });

  it('un acierto limpia los fallos', () => {
    const l = new LoginLimiter(2, 1000);
    l.fail('k', 0);
    l.succeed('k');
    l.fail('k', 1);
    expect(l.retryAfter('k', 2)).toBe(0);
  });
});
