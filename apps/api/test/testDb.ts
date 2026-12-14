/**
 * Bases para pruebas de integración. Usa variables PROPIAS, no DATABASE_URL:
 * importar Prisma carga los .env de packages/db y packages/identity-vault, y
 * las pruebas terminarían escribiendo en las bases reales. Exige *_test.
 */
export const TEST_DB = process.env.TEST_DATABASE_URL;
export const TEST_IDENTITY_DB = process.env.TEST_IDENTITY_DATABASE_URL;

const isTestDb = (url?: string) => Boolean(url && /\/[^/?]*_test(\?|$)/.test(url));
if ((TEST_DB || TEST_IDENTITY_DB) && !(isTestDb(TEST_DB) && isTestDb(TEST_IDENTITY_DB))) {
  throw new Error('TEST_DATABASE_URL y TEST_IDENTITY_DATABASE_URL deben apuntar a bases cuyo nombre termine en _test');
}

export const integrationEnabled = isTestDb(TEST_DB) && isTestDb(TEST_IDENTITY_DB);

/** El cuerpo de un describe corre aunque se omita; Prisma no conecta hasta usarse. */
const UNUSED = 'postgresql://omitida@localhost:5432/omitida_test';
export const testDbUrl = TEST_DB ?? UNUSED;
export const testIdentityDbUrl = TEST_IDENTITY_DB ?? UNUSED;
