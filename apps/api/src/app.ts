import cors from '@fastify/cors';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Container } from './container';
import { adminRoutes } from './routes/admin.routes';
import { onboardingRoutes } from './routes/onboarding.routes';

declare module 'fastify' {
  interface FastifyInstance {
    services: Container;
  }
}

export interface AppOptions {
  corsOrigins: string[];
  logger?: FastifyServerOptions['logger'];
}

/** Lo mínimo que /health necesita de cada base: poder ejecutar una consulta. */
type Pingable = { $queryRaw(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<unknown> };

async function ping(client: Pingable): Promise<'ok' | 'error'> {
  try {
    await client.$queryRaw`SELECT 1`;
    return 'ok';
  } catch {
    return 'error';
  }
}

/**
 * Construye la app sin abrir el puerto, para poder probarla con app.inject().
 * Los servicios quedan disponibles en las rutas como app.services.
 */
export async function buildApp(services: Container, opts: AppOptions): Promise<FastifyInstance> {
  // El log de Fastify registra método, URL y estado; nunca cuerpos (pueden traer datos de salud).
  const app = Fastify({ logger: opts.logger ?? false });

  await app.register(cors, {
    origin: opts.corsOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.decorate('services', services);

  // Lista de rutas para la página de inicio (se llena al registrar cada ruta).
  const routes: string[] = [];
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) if (method !== 'HEAD' && method !== 'OPTIONS') routes.push(`${method} ${r.url}`);
  });

  app.get('/', async () => ({ name: 'SIFUS API', status: 'running', routes }));

  app.get('/health', async (_req, reply) => {
    const [health, identity] = await Promise.all([ping(services.db), ping(services.vaultDb)]);
    const ok = health === 'ok' && identity === 'ok';
    return reply.code(ok ? 200 : 503).send({ status: ok ? 'ok' : 'degraded', databases: { sifus: health, sifus_identity: identity } });
  });

  await app.register(onboardingRoutes);
  await app.register(adminRoutes);

  return app;
}
