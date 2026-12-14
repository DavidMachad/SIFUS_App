/**
 * Contrato app ↔ servidor: lo que la app REALMENTE envía (toOnboardingPayload)
 * debe pasar la validación de POST /onboarding. Si una de las dos partes cambia
 * un campo o un enum, esta prueba falla. No toca bases de datos.
 */
import { describe, expect, it } from 'vitest';
import { initialDraft, type CharacterDraft } from '../../mobile/src/features/onboarding/state/characterDraft';
import { toOnboardingPayload } from '../../mobile/src/features/onboarding/state/payload';
import { buildApp } from '../src/app';
import type { Container } from '../src/container';
import type { OnboardingInput } from '../src/modules/onboarding/onboarding.schema';

const complete: CharacterDraft = {
  ...initialDraft,
  displayName: 'Ceiba',
  archetype: 'GUARDIAN',
  birthDate: '1990-03-10',
  sexForReference: 'FEMALE',
  setting: 'WORKPLACE',
  sleepHoursNight: 5.5,
  sleepQuality: 2,
  perceivedStress: 8,
  waterIntakeLiters: 1.5,
  trainingExperience: 'BEGINNER',
  weeklyFrequency: 1,
  avgSessionMinutes: 30,
  preferredModalities: ['WALKING', 'YOGA_PILATES'],
  perceivedBarriers: ['TIME', 'MOTIVATION'],
  smokingStatus: 'FORMER',
  sittingHoursPerDay: 9,
  screenMinutesBeforeBed: 60,
  readinessScreen: { heartCondition: false, chestPain: false, medication: true },
  injuries: [{ region: 'KNEE', status: 'ACTIVE', currentPain: 5 }],
  measurementMode: 'EVALUATOR',
  heightCm: 160,
  weightKg: 72,
  perimeterTrials: { WAIST: [88.0, 88.4], ARM_RELAXED: [29, 29] },
  spiritualOrientation: 'MINDFULNESS',
  purposeStatement: 'Estar bien para mi familia',
  strengths: ['PERSEVERANCE', 'HOPE'],
};

async function send(payload: unknown) {
  const received: OnboardingInput[] = [];
  const services = {
    onboarding: { complete: async (input: OnboardingInput) => (received.push(input), { userId: 'u-1', researchCode: 'SIFUS-TEST0001', requiresMedicalClearance: false }) },
    sessions: { issue: () => 'token' },
  } as unknown as Container;
  const app = await buildApp(services, { corsOrigins: [] });
  const res = await app.inject({ method: 'POST', url: '/onboarding', payload: JSON.parse(JSON.stringify(payload)) });
  await app.close();
  return { res, received };
}

describe('Contrato POST /onboarding con la app', () => {
  it.each([
    ['completo, con evaluador', complete],
    ['autorreporte', { ...complete, measurementMode: 'SELF' as const, perimeterTrials: { WAIST: [88] } }],
    ['medidas más adelante y casi todo omitido', {
      ...initialDraft, displayName: 'Ra', archetype: 'SAGE' as const, birthDate: '2001-12-31', setting: 'COMMUNITY' as const,
      sleepHoursNight: 7, perceivedStress: 3, trainingExperience: 'NONE' as const, weeklyFrequency: 0, avgSessionMinutes: 5,
      spiritualOrientation: 'SECULAR_PURPOSE' as const,
    }],
  ])('acepta el payload de la app: %s', async (_name, draft) => {
    const { res, received } = await send(toOnboardingPayload(draft));
    expect(res.json()).toMatchObject({ userId: 'u-1', sessionToken: 'token' });
    expect(res.statusCode).toBe(201);
    expect(received[0]?.identity.birthDate).toBe(draft.birthDate);
  });
});
