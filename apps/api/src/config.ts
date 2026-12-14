import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Configuración del servidor. Se lee de variables de entorno; en desarrollo,
 * de apps/api/.env (ver .env.example). Las variables ya definidas en el
 * entorno tienen prioridad sobre el archivo.
 */
export interface ApiConfig {
  host: string;
  port: number;
  corsOrigins: string[];
  databaseUrl: string;
  identityDatabaseUrl: string;
  /** KEK de desarrollo (256 bits) para FieldCipher vía LocalDevKekProvider. */
  devKek: Buffer;
  /** Llave HMAC (256 bits) del índice ciego de la bóveda de identidad. */
  blindIndexKey: Buffer;
  /** Llave HMAC (256 bits) que firma los tokens de sesión de desarrollo. */
  sessionKey: Buffer;
}

const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), '../.env');

export function loadEnvFile(path = ENV_FILE): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Falta la variable de entorno ${name} (ver apps/api/.env.example)`);
  return value;
}

function key256(env: NodeJS.ProcessEnv, name: string): Buffer {
  const hex = required(env, name);
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`${name} debe tener 64 caracteres hexadecimales (256 bits). Genera una con: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`);
  }
  return Buffer.from(hex, 'hex');
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const port = Number(env.API_PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error(`API_PORT inválido: ${env.API_PORT}`);
  const devKek = key256(env, 'DEV_KEK_HEX');
  const blindIndexKey = key256(env, 'BLIND_INDEX_KEY_HEX');
  const sessionKey = key256(env, 'SESSION_KEY_HEX');
  if (devKek.equals(blindIndexKey) || devKek.equals(sessionKey) || blindIndexKey.equals(sessionKey)) {
    throw new Error('DEV_KEK_HEX, BLIND_INDEX_KEY_HEX y SESSION_KEY_HEX deben ser llaves distintas');
  }
  return {
    host: env.API_HOST ?? '0.0.0.0',
    port,
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:8081').split(',').map((o) => o.trim()).filter(Boolean),
    databaseUrl: required(env, 'DATABASE_URL'),
    identityDatabaseUrl: required(env, 'IDENTITY_DATABASE_URL'),
    devKek,
    blindIndexKey,
    sessionKey,
  };
}
