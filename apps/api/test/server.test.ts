import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { readConfig } from '../src/config';
import type { Container } from '../src/container';

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const baseEnv = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/sifus',
  IDENTITY_DATABASE_URL: 'postgresql://u:p@localhost:5432/sifus_identity',
  DEV_KEK_HEX: KEY_A,
  BLIND_INDEX_KEY_HEX: KEY_B,
  SESSION_KEY_HEX: 'c'.repeat(64),
};

describe('readConfig', () => {
  it('usa valores por defecto razonables', () => {
    const c = readConfig(baseEnv);
    expect(c.port).toBe(3000);
    expect(c.corsOrigins).toEqual(['http://localhost:8081']);
    expect(c.devKek).toHaveLength(32);
  });

  it('separa varios orígenes de CORS', () => {
    expect(readConfig({ ...baseEnv, CORS_ORIGINS: 'http://localhost:8081, http://192.168.1.5:8081' }).corsOrigins)
      .toEqual(['http://localhost:8081', 'http://192.168.1.5:8081']);
  });

  it('exige las bases de datos', () => {
    expect(() => readConfig({ ...baseEnv, DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('rechaza llaves que no son de 256 bits o que se repiten', () => {
    expect(() => readConfig({ ...baseEnv, DEV_KEK_HEX: 'abc' })).toThrow(/64 caracteres/);
    expect(() => readConfig({ ...baseEnv, BLIND_INDEX_KEY_HEX: KEY_A })).toThrow(/distintas/);
  });

  it('rechaza un puerto inválido', () => {
    expect(() => readConfig({ ...baseEnv, API_PORT: 'abc' })).toThrow(/API_PORT/);
  });
});

function fakeServices(sifusUp: boolean, identityUp: boolean): Container {
  const client = (up: boolean) => ({ $queryRaw: async () => { if (!up) throw new Error('caída'); return [1]; } });
  return { db: client(sifusUp), vaultDb: client(identityUp), close: async () => {} } as unknown as Container;
}

describe('GET /', () => {
  it('describe la API y lista sus rutas', async () => {
    const app = await buildApp(fakeServices(true, true), { corsOrigins: ['http://localhost:8081'] });
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'SIFUS API', status: 'running' });
    expect(res.json().routes).toEqual(expect.arrayContaining(['GET /', 'GET /health']));
    await app.close();
  });
});

describe('GET /health', () => {
  it('responde 200 cuando las dos bases contestan', async () => {
    const app = await buildApp(fakeServices(true, true), { corsOrigins: ['http://localhost:8081'] });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', databases: { sifus: 'ok', sifus_identity: 'ok' } });
    await app.close();
  });

  it('responde 503 si una base no contesta', async () => {
    const app = await buildApp(fakeServices(true, false), { corsOrigins: ['http://localhost:8081'] });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json().databases.sifus_identity).toBe('error');
    await app.close();
  });

  it('permite CORS solo desde los orígenes configurados', async () => {
    const app = await buildApp(fakeServices(true, true), { corsOrigins: ['http://localhost:8081'] });
    const ok = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://localhost:8081' } });
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:8081');
    const other = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://evil.example' } });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });
});
