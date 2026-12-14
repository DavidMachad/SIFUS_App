import { Prisma } from '@sifus/identity-client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { onboardingBodySchema, type OnboardingInput } from '../modules/onboarding/onboarding.schema';
import { OnboardingError } from '../modules/onboarding/onboarding.service';

/** subjectId de la sesión (Authorization: Bearer <token>) o null. */
export function sessionUser(app: FastifyInstance, req: FastifyRequest): string | null {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return app.services.sessions.verify(token);
}

export async function onboardingRoutes(app: FastifyInstance): Promise<void> {
  /** Creador de Personaje: guarda a la persona y devuelve su sesión. */
  app.post<{ Body: OnboardingInput }>('/onboarding', { schema: { body: onboardingBodySchema } }, async (req, reply) => {
    try {
      const result = await app.services.onboarding.complete(req.body);
      const sessionToken = app.services.sessions.issue(result.userId);
      return reply.code(201).send({ ...result, sessionToken });
    } catch (err) {
      if (err instanceof OnboardingError) return reply.code(err.statusCode).send({ error: err.message });
      // Dos registros simultáneos con el mismo correo: lo frena la restricción única.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return reply.code(409).send({ error: 'Ese correo ya tiene un personaje registrado' });
      }
      throw err;
    }
  });

  /** Perfil del jugador de la sesión (sin datos personales). */
  app.get('/me', async (req, reply) => {
    const userId = sessionUser(app, req);
    if (!userId) return reply.code(401).send({ error: 'Sesión inválida o vencida' });
    const user = await app.services.db.user.findUnique({
      where: { id: userId },
      select: {
        researchCode: true,
        profile: { select: { displayName: true, archetype: true, playerLevel: true, totalXp: true, spiritualOrientation: true, onboardingCompletedAt: true } },
        clinicalHistory: { select: { requiresMedicalClearance: true } },
        strengths: { select: { strength: true } },
      },
    });
    if (!user) return reply.code(404).send({ error: 'No encontramos tu personaje' });
    return {
      userId,
      researchCode: user.researchCode,
      profile: user.profile,
      requiresMedicalClearance: user.clinicalHistory?.requiresMedicalClearance ?? false,
      strengths: user.strengths.map((s) => s.strength),
    };
  });
}
