/**
 * POST /onboarding y GET /me contra PostgreSQL real (bases *_test).
 * Se omite sin TEST_DATABASE_URL y TEST_IDENTITY_DATABASE_URL (ver testDb.ts).
 */
import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { buildContainer, type Container } from '../src/container';
import { OnboardingService } from '../src/modules/onboarding/onboarding.service';
import { aadFor } from '../src/security/fieldEncryption';
import { integrationEnabled, testDbUrl, testIdentityDbUrl } from './testDb';

/** Lo que envía la app (toOnboardingPayload) para una persona típica. */
function payload(overrides: Record<string, unknown> = {}) {
  return {
    identity: { birthDate: '1998-03-21' },
    profile: { displayName: 'Ceiba', archetype: 'GUARDIAN', birthYear: 1998, spiritualOrientation: 'NATURE', sexForReference: 'FEMALE', setting: 'EDUCATIONAL', purposeStatement: '  Cuidar de mi familia  ' },
    anamnesis: {
      phase: 'BASELINE', sleepHoursNight: 6.5, sleepQuality: 3, perceivedStress: 6, waterIntakeLiters: 1.5, trainingExperience: 'BEGINNER',
      weeklyFrequency: 2, avgSessionMinutes: 30, preferredModalities: ['WALKING', 'DANCE'], perceivedBarriers: ['TIME'], smokingStatus: 'NEVER',
      sittingHoursPerDay: 8, screenMinutesBeforeBed: 45,
    },
    clinical: { requiresMedicalClearance: false, readinessScreen: { heartCondition: false, medication: true }, injuries: [{ region: 'KNEE', status: 'RECOVERING', currentPain: 3 }] },
    bodyAssessment: {
      phase: 'BASELINE', source: 'EVALUATOR', protocolVersion: 'SIFUS-PROT-v1', heightCm: 162, weightKg: 61.4,
      // La app manda valueCm, pero el servidor lo recalcula (aquí, a propósito, mal).
      perimeters: [{ site: 'WAIST', side: 'NOT_APPLICABLE', trialsCm: [74.2, 74.4], valueCm: 99 }],
    },
    strengths: ['KINDNESS', 'HOPE'],
    pendingSideQuests: ['MEDICATIONS'],
    ...overrides,
  };
}

describe.skipIf(!integrationEnabled)('Onboarding (integración)', () => {
  let services: Container;
  let app: FastifyInstance;

  beforeAll(async () => {
    services = buildContainer(
      {
        host: '127.0.0.1', port: 0, corsOrigins: [], databaseUrl: testDbUrl, identityDatabaseUrl: testIdentityDbUrl,
        devKek: randomBytes(32), blindIndexKey: randomBytes(32), sessionKey: randomBytes(32),
      },
      { notify: async () => {} },
    );
    app = await buildApp(services, { corsOrigins: [] });
  });

  afterAll(async () => {
    await app?.close();
    await services?.close();
  });

  it('guarda al jugador anónimo en las dos bases y devuelve su sesión', async () => {
    const res = await app.inject({ method: 'POST', url: '/onboarding', payload: payload() });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({ requiresMedicalClearance: true });
    expect(body.researchCode).toMatch(/^SIFUS-[A-Z2-9]{8}$/);
    expect(typeof body.sessionToken).toBe('string');

    // Bóveda: solo la fecha de nacimiento, cifrada; sin correo ni nombre.
    const identity = await services.vaultDb.identity.findUniqueOrThrow({ where: { subjectId: body.userId } });
    expect(identity.emailBlindIndex).toBeNull();
    expect(identity.fullNameCiphertext).toBeNull();
    expect(identity.birthDateCiphertext).not.toContain('1998');
    expect(await services.cipher.decrypt(identity.birthDateCiphertext!, aadFor('identities', 'birthDate', body.userId))).toBe('1998-03-21');

    // Base de salud: seudónima, con todo el Creador de Personaje.
    const user = await services.db.user.findUniqueOrThrow({
      where: { id: body.userId },
      include: { profile: true, anamneses: true, clinicalHistory: true, injuries: true, strengths: true, consents: true, assessments: { include: { anthropometry: true, perimeters: true } } },
    });
    expect(user.profile).toMatchObject({ displayName: 'Ceiba', birthYear: 1998, purposeStatement: 'Cuidar de mi familia' });
    expect(user.profile?.onboardingCompletedAt).toBeInstanceOf(Date);
    expect(Number(user.anamneses[0]?.sleepHoursNight)).toBe(6.5);
    expect(user.anamneses[0]?.preferredModalities).toEqual(['WALKING', 'DANCE']);
    expect(user.clinicalHistory).toMatchObject({ requiresMedicalClearance: true, medicalConditions: ['PARQ:medication'] });
    expect(user.injuries).toHaveLength(1);
    expect(user.strengths.map((s) => s.strength).sort()).toEqual(['HOPE', 'KINDNESS']);
    expect(user.consents).toHaveLength(0); // el consentimiento es un acto aparte
    const assessment = user.assessments[0]!;
    expect(assessment).toMatchObject({ phase: 'BASELINE', source: 'EVALUATOR' });
    expect(Number(assessment.anthropometry?.weightKg)).toBe(61.4);
    expect(Number(assessment.perimeters[0]?.valueCm)).toBe(74.3); // ISAK: media de dos tomas
  });

  it('GET /me responde con la sesión y la exige', async () => {
    const created = (await app.inject({ method: 'POST', url: '/onboarding', payload: payload({ bodyAssessment: null, strengths: [] }) })).json();
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${created.sessionToken}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ userId: created.userId, researchCode: created.researchCode, profile: { displayName: 'Ceiba', playerLevel: 1 }, strengths: [] });
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer falso.token' } })).statusCode).toBe(401);
  });

  it('acepta correo y nombre opcionales y no repite correos', async () => {
    const email = `ceiba.${Date.now()}@example.org`;
    const first = await app.inject({ method: 'POST', url: '/onboarding', payload: payload({ identity: { birthDate: '1998-03-21', email, fullName: 'Ana Ceiba' } }) });
    expect(first.statusCode).toBe(201);
    const second = await app.inject({ method: 'POST', url: '/onboarding', payload: payload({ identity: { birthDate: '1990-01-01', email: email.toUpperCase() } }) });
    expect(second.statusCode).toBe(409);
  });

  it('rechaza datos inválidos sin crear nada', async () => {
    const before = await services.vaultDb.identity.count();
    const bad = await app.inject({ method: 'POST', url: '/onboarding', payload: payload({ profile: { ...payload().profile, archetype: 'DRAGON' } }) });
    expect(bad.statusCode).toBe(400);
    const future = await app.inject({ method: 'POST', url: '/onboarding', payload: payload({ identity: { birthDate: '2999-01-01' } }) });
    expect(future.statusCode).toBe(400);
    const impossible = await app.inject({ method: 'POST', url: '/onboarding', payload: payload({ identity: { birthDate: '1998-02-30' } }) });
    expect(impossible.statusCode).toBe(400);
    expect(await services.vaultDb.identity.count()).toBe(before);
  });

  it('si falla la base de salud, descarta la identidad recién creada', async () => {
    const before = await services.vaultDb.identity.count();
    const failingDb = { $transaction: async () => { throw new Error('base de salud caída'); } } as unknown as PrismaClient;
    const service = new OnboardingService(failingDb, services.vault);
    await expect(service.complete(payload() as never)).rejects.toThrow('base de salud caída');
    expect(await services.vaultDb.identity.count()).toBe(before);
  });
});
