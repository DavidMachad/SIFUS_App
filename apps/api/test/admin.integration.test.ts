/**
 * Login del equipo, roles y permisos contra PostgreSQL real (bases *_test).
 * Se omite sin TEST_DATABASE_URL y TEST_IDENTITY_DATABASE_URL (ver testDb.ts).
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { buildContainer, type Container } from '../src/container';
import type { StaffRole } from '../src/modules/staff/staff.service';
import { integrationEnabled, testDbUrl, testIdentityDbUrl } from './testDb';

const PASSWORD = 'clave-de-prueba-123';

describe.skipIf(!integrationEnabled)('Panel del equipo (integración)', () => {
  let services: Container;
  let app: FastifyInstance;
  const run = Date.now();
  const emailOf = (who: string) => `${who}.${run}@sifus.test`;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const login = (email: string, password = PASSWORD) => app.inject({ method: 'POST', url: '/auth/login', payload: { email, password } });
  const as = (who: string) => ({ authorization: `Bearer ${tokens[who]}` });

  beforeAll(async () => {
    services = buildContainer(
      { host: '127.0.0.1', port: 0, corsOrigins: [], databaseUrl: testDbUrl, identityDatabaseUrl: testIdentityDbUrl, devKek: randomBytes(32), blindIndexKey: randomBytes(32), sessionKey: randomBytes(32) },
      { notify: async () => {} },
    );
    app = await buildApp(services, { corsOrigins: [] });
    for (const [who, role] of [['admin', 'ADMIN'], ['admin2', 'ADMIN'], ['evaluador', 'EVALUATOR'], ['investigador', 'RESEARCHER']] as [string, StaffRole][]) {
      ids[who] = (await services.staff.createAccount({ email: emailOf(who), password: PASSWORD, role })).userId;
      const res = await login(emailOf(who));
      expect(res.statusCode).toBe(200);
      tokens[who] = res.json().token;
    }
    // Un participante creado por el onboarding, con su token de jugador.
    const player = await app.inject({
      method: 'POST', url: '/onboarding',
      payload: {
        identity: { birthDate: '1995-06-01' },
        profile: { displayName: `Jugador${run}`, archetype: 'SAGE', spiritualOrientation: 'NATURE', sexForReference: 'UNDISCLOSED', setting: 'COMMUNITY' },
        anamnesis: { phase: 'BASELINE', sleepHoursNight: 7, perceivedStress: 3, trainingExperience: 'NONE', weeklyFrequency: 0, avgSessionMinutes: 10, preferredModalities: [], perceivedBarriers: [], smokingStatus: 'NEVER' },
        clinical: { readinessScreen: {}, injuries: [] },
        bodyAssessment: null,
        strengths: [],
      },
    });
    expect(player.statusCode).toBe(201);
    ids.jugador = player.json().userId;
    tokens.jugador = player.json().sessionToken;
  });

  afterAll(async () => {
    await app?.close();
    await services?.close();
  });

  it('el login devuelve rol y permisos, y no revela si el correo existe', async () => {
    const ok = await login(emailOf('evaluador'));
    expect(ok.json()).toMatchObject({ user: { role: 'EVALUATOR' }, permissions: expect.arrayContaining(['assessments.record']) });
    const wrongPass = await login(emailOf('evaluador'), 'otra-clave-123');
    const noUser = await login(`nadie.${run}@sifus.test`);
    expect(wrongPass.statusCode).toBe(401);
    expect(noUser.statusCode).toBe(401);
    expect(wrongPass.json()).toEqual(noUser.json());
  });

  it('bloquea tras 5 intentos fallidos', async () => {
    const email = emailOf('investigador');
    for (let i = 0; i < 5; i++) expect((await login(email, 'mala-clave-0000')).statusCode).toBe(401);
    const blocked = await login(email); // ni con la clave correcta
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('GET /auth/me describe la sesión', async () => {
    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: as('admin') });
    expect(me.json()).toMatchObject({ id: ids.admin, role: 'ADMIN', roleLabel: 'Administrador' });
    expect(me.json().researchCode).toMatch(/^STAFF-/);
  });

  it('un token de jugador no abre el panel, ni sin token', async () => {
    expect((await app.inject({ method: 'GET', url: '/auth/me', headers: as('jugador') })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/admin/users' })).statusCode).toBe(401);
  });

  it('cada rol ve solo lo que le corresponde', async () => {
    const get = (url: string, who: string) => app.inject({ method: 'GET', url, headers: as(who) });
    // Evaluador: participantes sí (sin el equipo ni hasLogin), agregados no.
    const evalList = (await get('/admin/users?pageSize=100', 'evaluador')).json();
    expect(evalList.items.every((u: { role: string }) => u.role === 'PARTICIPANT')).toBe(true);
    expect(evalList.items[0]).not.toHaveProperty('hasLogin');
    expect((await get('/admin/users?role=ADMIN', 'evaluador')).json().items.every((u: { role: string }) => u.role === 'PARTICIPANT')).toBe(true);
    expect((await get('/admin/stats', 'evaluador')).statusCode).toBe(403);
    // Investigador: agregados sí, lista de personas no.
    expect((await get('/admin/users', 'investigador')).statusCode).toBe(403);
    const stats = (await get('/admin/stats', 'investigador')).json();
    expect(stats.minCell).toBe(5);
    for (const n of Object.values(stats.participantsBySetting)) expect(n === null || (n as number) >= 5).toBe(true);
    // Todos los del equipo ven la matriz; solo el admin crea cuentas.
    expect((await get('/admin/permissions', 'evaluador')).json().roles).toHaveLength(4);
    const create = (who: string) => app.inject({ method: 'POST', url: '/admin/staff', headers: as(who), payload: { email: emailOf(`nuevo-${who}`), password: PASSWORD, role: 'EVALUATOR' } });
    expect((await create('evaluador')).statusCode).toBe(403);
    expect((await create('admin')).statusCode).toBe(201);
  });

  it('el admin ve a todos con su estado de login', async () => {
    const list = (await app.inject({ method: 'GET', url: `/admin/users?search=${run}`, headers: as('admin') })).json();
    const player = list.items.find((u: { id: string }) => u.id === ids.jugador);
    expect(player).toMatchObject({ role: 'PARTICIPANT', displayName: `Jugador${run}`, hasLogin: false });
    const staffList = (await app.inject({ method: 'GET', url: '/admin/users?role=EVALUATOR&pageSize=100', headers: as('admin') })).json();
    expect(staffList.items.find((u: { id: string }) => u.id === ids.evaluador)).toMatchObject({ hasLogin: true });
  });

  it('cambia roles con bitácora; el cambio aplica de inmediato', async () => {
    const patch = (who: string, target: string, role: string) => app.inject({ method: 'PATCH', url: `/admin/users/${target}/role`, headers: as(who), payload: { role } });
    expect((await patch('evaluador', ids.investigador!, 'ADMIN')).statusCode).toBe(403);
    expect((await patch('admin', ids.admin!, 'EVALUATOR')).statusCode).toBe(403); // a sí mismo no

    expect((await app.inject({ method: 'GET', url: '/admin/stats', headers: as('evaluador') })).statusCode).toBe(403);
    expect((await patch('admin', ids.evaluador!, 'RESEARCHER')).json()).toEqual({ id: ids.evaluador, role: 'RESEARCHER' });
    // Mismo token, nuevo rol: ya ve agregados y ya no ve participantes.
    expect((await app.inject({ method: 'GET', url: '/admin/stats', headers: as('evaluador') })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/admin/users', headers: as('evaluador') })).statusCode).toBe(403);

    const history = (await app.inject({ method: 'GET', url: `/admin/users/${ids.evaluador}/role-history`, headers: as('admin') })).json();
    expect(history.items[0]).toMatchObject({ fromRole: 'EVALUATOR', toRole: 'RESEARCHER' });
    expect(history.items[0].actor.researchCode).toMatch(/^STAFF-/);
  });

  it('valida las cuentas nuevas', async () => {
    const post = (payload: object) => app.inject({ method: 'POST', url: '/admin/staff', headers: as('admin'), payload });
    expect((await post({ email: emailOf('corta'), password: 'corta', role: 'EVALUATOR' })).json().error).toMatch(/10 caracteres/);
    expect((await post({ email: emailOf('admin'), password: PASSWORD, role: 'EVALUATOR' })).statusCode).toBe(409);
    expect((await post({ email: emailOf('rol'), password: PASSWORD, role: 'PARTICIPANT' })).statusCode).toBe(400);
  });
});
