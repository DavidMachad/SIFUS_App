import { buildApp } from './app';
import { loadEnvFile, readConfig } from './config';
import { buildContainer, logNotifier } from './container';

/** Punto de entrada: npm run dev --workspace @sifus/api */
loadEnvFile();
const config = readConfig();

const logger = { level: process.env.LOG_LEVEL ?? 'info' };
let log: (msg: string) => void = console.warn;
const services = buildContainer(config, logNotifier((msg) => log(msg)));
const app = await buildApp(services, { corsOrigins: config.corsOrigins, logger });
log = (msg) => app.log.warn(msg);

const shutdown = async (signal: string) => {
  app.log.info(`Recibido ${signal}, cerrando…`);
  await app.close();
  await services.close();
  process.exit(0);
};
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  await services.close();
  process.exit(1);
}
