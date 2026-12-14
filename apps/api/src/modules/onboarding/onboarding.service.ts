import type { PrismaClient } from '@prisma/client';
import { isakFinalValue } from '@sifus/core';
import { newResearchCode } from '../../shared/researchCode';
import type { IdentityVaultService } from '../identity/identityVault.service';
import { READINESS_SCREEN_IDS, type OnboardingInput } from './onboarding.schema';

export class OnboardingError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

export interface OnboardingResult {
  userId: string;
  researchCode: string;
  requiresMedicalClearance: boolean;
}

function parseBirthDate(iso: string, now: Date): Date {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) throw new OnboardingError('La fecha de nacimiento no es una fecha válida', 400);
  if (date > now) throw new OnboardingError('La fecha de nacimiento no puede estar en el futuro', 400);
  if (now.getUTCFullYear() - date.getUTCFullYear() > 120) throw new OnboardingError('Revisa la fecha de nacimiento', 400);
  return date;
}

/**
 * Creador de Personaje → bases de datos.
 *
 * 1. Bóveda de identidad: fecha de nacimiento (y correo/nombre si llegan), cifrados.
 * 2. Base de salud, en UNA transacción: usuario seudónimo, perfil, anamnesis,
 *    tamizaje, lesiones, fortalezas y la valoración corporal inicial.
 * Si el paso 2 falla, se descarta la identidad del paso 1 (no quedan huérfanos).
 *
 * No crea consentimiento de investigación: ese es un acto aparte (Res. 8430).
 * Lo pendiente (misiones secundarias) se deriva de lo que falta; no se guarda.
 */
export class OnboardingService {
  constructor(private readonly db: PrismaClient, private readonly vault: IdentityVaultService) {}

  async complete(input: OnboardingInput, now = new Date()): Promise<OnboardingResult> {
    const birthDate = parseBirthDate(input.identity.birthDate, now);
    const birthYear = birthDate.getUTCFullYear();
    // TODO(SECURITY.md, Res. 8430): los menores de 18 requieren asentimiento y
    // acudiente. Por decisión del equipo se aceptan mientras ese flujo no exista.

    // El servidor no confía en la app para lo clínico: recalcula el aval médico
    // y el valor ISAK de cada perímetro.
    const screenYes = READINESS_SCREEN_IDS.filter((id) => input.clinical.readinessScreen[id] === true);
    const requiresMedicalClearance = screenYes.length > 0;

    if (input.identity.email && (await this.vault.findSubjectByEmail(input.identity.email))) {
      throw new OnboardingError('Ese correo ya tiene un personaje registrado', 409);
    }
    const userId = await this.vault.register({ birthDate: input.identity.birthDate, email: input.identity.email, fullName: input.identity.fullName });

    try {
      const researchCode = newResearchCode();
      const { profile, anamnesis, clinical, bodyAssessment } = input;
      await this.db.$transaction(async (tx) => {
        await tx.user.create({ data: { id: userId, researchCode } });
        await tx.playerProfile.create({
          data: {
            userId,
            displayName: profile.displayName.trim(),
            archetype: profile.archetype,
            birthYear,
            sexForReference: profile.sexForReference,
            setting: profile.setting,
            spiritualOrientation: profile.spiritualOrientation,
            purposeStatement: profile.purposeStatement?.trim() || null,
            onboardingCompletedAt: now,
          },
        });
        await tx.anamnesis.create({
          data: {
            userId,
            phase: 'BASELINE',
            recordedAt: now,
            sleepHoursNight: anamnesis.sleepHoursNight,
            sleepQuality: anamnesis.sleepQuality ?? null,
            perceivedStress: anamnesis.perceivedStress,
            waterIntakeLiters: anamnesis.waterIntakeLiters ?? null,
            trainingExperience: anamnesis.trainingExperience,
            weeklyFrequency: anamnesis.weeklyFrequency,
            avgSessionMinutes: anamnesis.avgSessionMinutes,
            preferredModalities: anamnesis.preferredModalities,
            perceivedBarriers: anamnesis.perceivedBarriers,
            smokingStatus: anamnesis.smokingStatus,
            sittingHoursPerDay: anamnesis.sittingHoursPerDay ?? null,
            screenMinutesBeforeBed: anamnesis.screenMinutesBeforeBed ?? null,
          },
        });
        await tx.clinicalHistory.create({
          data: {
            userId,
            // Respuestas "sí" del tamizaje previo a la actividad física (adaptado del PAR-Q+).
            medicalConditions: screenYes.map((id) => `PARQ:${id}`),
            requiresMedicalClearance,
          },
        });
        if (clinical.injuries.length > 0) {
          await tx.injuryRecord.createMany({
            data: clinical.injuries.map((i) => ({ userId, region: i.region, status: i.status, currentPain: i.currentPain ?? null, reportedAt: now })),
          });
        }
        if (input.strengths.length > 0) {
          await tx.playerStrength.createMany({ data: input.strengths.map((strength) => ({ userId, strength, fromVia: false, equippedAt: now })) });
        }
        if (bodyAssessment) {
          const assessment = await tx.assessment.create({
            data: { userId, phase: 'BASELINE', assessedAt: now, source: bodyAssessment.source, protocolVersion: bodyAssessment.protocolVersion },
          });
          // La ficha antropométrica exige estatura y peso juntos.
          if (bodyAssessment.heightCm !== undefined && bodyAssessment.weightKg !== undefined) {
            await tx.anthropometricRecord.create({ data: { assessmentId: assessment.id, heightCm: bodyAssessment.heightCm, weightKg: bodyAssessment.weightKg } });
          }
          if (bodyAssessment.perimeters.length > 0) {
            await tx.perimeterMeasurement.createMany({
              data: bodyAssessment.perimeters.map((p) => ({
                assessmentId: assessment.id, site: p.site, side: p.side, trialsCm: p.trialsCm, valueCm: isakFinalValue(p.trialsCm),
              })),
            });
          }
        }
      });
      return { userId, researchCode, requiresMedicalClearance };
    } catch (err) {
      await this.vault.discard(userId).catch(() => undefined);
      throw err;
    }
  }
}
