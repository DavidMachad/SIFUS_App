import {
  AvatarArchetype, BodyRegion, ImplementationSetting, InjuryStatus, PerimeterSite, SexForReference,
  SmokingStatus, SpiritualOrientation, TrainingExperience, TrainingModality, ViaStrength,
} from '@prisma/client';

/**
 * Cuerpo de POST /onboarding. Refleja OnboardingPayload de la app
 * (apps/mobile/src/features/onboarding/state/payload.ts). Los enums salen de
 * Prisma para que la validación no se desincronice de la base.
 */
export interface OnboardingInput {
  identity: { birthDate: string; email?: string; fullName?: string };
  profile: {
    displayName: string;
    archetype: AvatarArchetype;
    birthYear?: number;
    spiritualOrientation: SpiritualOrientation;
    sexForReference: SexForReference;
    setting: ImplementationSetting;
    purposeStatement?: string;
  };
  anamnesis: {
    phase: 'BASELINE';
    sleepHoursNight: number;
    sleepQuality?: number;
    perceivedStress: number;
    waterIntakeLiters?: number;
    trainingExperience: TrainingExperience;
    weeklyFrequency: number;
    avgSessionMinutes: number;
    preferredModalities: TrainingModality[];
    perceivedBarriers: string[];
    smokingStatus: SmokingStatus;
    sittingHoursPerDay?: number;
    screenMinutesBeforeBed?: number;
  };
  clinical: {
    requiresMedicalClearance?: boolean;
    readinessScreen: Record<string, boolean>;
    injuries: { region: BodyRegion; status: InjuryStatus; currentPain?: number }[];
  };
  bodyAssessment: null | {
    phase: 'BASELINE';
    source: 'EVALUATOR' | 'SELF_REPORTED';
    protocolVersion: string;
    heightCm?: number;
    weightKg?: number;
    perimeters: { site: PerimeterSite; side: 'RIGHT' | 'NOT_APPLICABLE'; trialsCm: number[]; valueCm?: number }[];
  };
  strengths: ViaStrength[];
  pendingSideQuests?: string[];
}

const e = (values: Record<string, string>) => ({ type: 'string', enum: Object.values(values) }) as const;
const num = (minimum: number, maximum: number) => ({ type: 'number', minimum, maximum }) as const;
const int = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum }) as const;
const text = (maxLength: number, minLength = 0) => ({ type: 'string', minLength, maxLength }) as const;

export const READINESS_SCREEN_IDS = ['heartCondition', 'chestPain', 'dizziness', 'chronicCondition', 'medication', 'pregnancy'] as const;

export const onboardingBodySchema = {
  type: 'object',
  required: ['identity', 'profile', 'anamnesis', 'clinical', 'bodyAssessment', 'strengths'],
  additionalProperties: false,
  properties: {
    identity: {
      type: 'object',
      required: ['birthDate'],
      additionalProperties: false,
      properties: {
        birthDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        email: { type: 'string', format: 'email', maxLength: 254 },
        fullName: text(200, 1),
      },
    },
    profile: {
      type: 'object',
      required: ['displayName', 'archetype', 'spiritualOrientation', 'setting'],
      additionalProperties: false,
      properties: {
        displayName: text(40, 1),
        archetype: e(AvatarArchetype),
        birthYear: int(1900, 2100),
        spiritualOrientation: e(SpiritualOrientation),
        sexForReference: e(SexForReference),
        setting: e(ImplementationSetting),
        purposeStatement: text(500),
      },
    },
    anamnesis: {
      type: 'object',
      required: ['phase', 'sleepHoursNight', 'perceivedStress', 'trainingExperience', 'weeklyFrequency', 'avgSessionMinutes'],
      additionalProperties: false,
      properties: {
        phase: { const: 'BASELINE' },
        sleepHoursNight: num(0, 24),
        sleepQuality: int(1, 5),
        perceivedStress: int(0, 10),
        waterIntakeLiters: num(0, 15),
        trainingExperience: e(TrainingExperience),
        weeklyFrequency: int(0, 14),
        avgSessionMinutes: int(0, 600),
        preferredModalities: { type: 'array', items: e(TrainingModality), uniqueItems: true, default: [] },
        perceivedBarriers: { type: 'array', items: text(80, 1), maxItems: 20, default: [] },
        smokingStatus: { ...e(SmokingStatus), default: 'UNDISCLOSED' },
        sittingHoursPerDay: num(0, 24),
        screenMinutesBeforeBed: int(0, 1440),
      },
    },
    clinical: {
      type: 'object',
      required: ['readinessScreen', 'injuries'],
      additionalProperties: false,
      properties: {
        requiresMedicalClearance: { type: 'boolean' },
        readinessScreen: {
          type: 'object',
          additionalProperties: false,
          properties: Object.fromEntries(READINESS_SCREEN_IDS.map((id) => [id, { type: 'boolean' }])),
        },
        injuries: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            required: ['region', 'status'],
            additionalProperties: false,
            properties: { region: e(BodyRegion), status: e(InjuryStatus), currentPain: int(0, 10) },
          },
        },
      },
    },
    bodyAssessment: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          required: ['phase', 'source', 'protocolVersion', 'perimeters'],
          additionalProperties: false,
          properties: {
            phase: { const: 'BASELINE' },
            source: { type: 'string', enum: ['EVALUATOR', 'SELF_REPORTED'] },
            protocolVersion: text(40, 1),
            heightCm: num(50, 250),
            weightKg: num(20, 350),
            perimeters: {
              type: 'array',
              maxItems: 14,
              items: {
                type: 'object',
                required: ['site', 'side', 'trialsCm'],
                additionalProperties: false,
                properties: {
                  site: e(PerimeterSite),
                  side: { type: 'string', enum: ['RIGHT', 'NOT_APPLICABLE'] },
                  trialsCm: { type: 'array', minItems: 1, maxItems: 3, items: num(5, 250) },
                  valueCm: num(5, 250),
                },
              },
            },
          },
        },
      ],
    },
    strengths: { type: 'array', items: e(ViaStrength), uniqueItems: true, maxItems: 5 },
    // La app la envía, pero se deriva de lo que falta: no se guarda.
    pendingSideQuests: { type: 'array', items: { type: 'string' } },
  },
} as const;
