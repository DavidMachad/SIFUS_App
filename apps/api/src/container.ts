import { PrismaClient } from '@prisma/client';
import { PrismaClient as IdentityClient } from '@sifus/identity-client';
import type { ApiConfig } from './config';
import { ClinicalExportService } from './modules/clinical-export/clinicalExport.service';
import { DailyPlanService } from './modules/daily-plan/dailyPlan.service';
import { IdentityVaultService } from './modules/identity/identityVault.service';
import { PassiveDataService } from './modules/passive/passive.service';
import { RedFlagService, type CareTeamNotifier } from './modules/safety/redFlag.service';
import { WellbeingService } from './modules/wellbeing/wellbeing.service';
import { FieldCipher, LocalDevKekProvider } from './security/fieldEncryption';

/** Clientes de base de datos y servicios de dominio, armados una sola vez. */
export interface Container {
  db: PrismaClient;
  vaultDb: IdentityClient;
  cipher: FieldCipher;
  vault: IdentityVaultService;
  passive: PassiveDataService;
  safety: RedFlagService;
  plans: DailyPlanService;
  wellbeing: WellbeingService;
  clinicalExport: ClinicalExportService;
  close(): Promise<void>;
}

/**
 * Notificador de desarrollo: solo registra en el log. En producción se
 * reemplaza por el canal real del equipo de salud (ver docs/CLINICAL_SAFETY.md).
 */
export function logNotifier(log: (msg: string) => void): CareTeamNotifier {
  return {
    notify: async (e) => log(`[bandera roja] nivel=${e.level} evento=${e.eventId} abierta=${e.openedAt.toISOString()}`),
  };
}

export function buildContainer(config: ApiConfig, notifier: CareTeamNotifier): Container {
  const db = new PrismaClient({ datasources: { db: { url: config.databaseUrl } } });
  const vaultDb = new IdentityClient({ datasources: { db: { url: config.identityDatabaseUrl } } });
  // LocalDevKekProvider es SOLO para desarrollo; en producción, un KMS (docs/SECURITY.md).
  const cipher = new FieldCipher(new LocalDevKekProvider(new Map([[1, config.devKek]]), 1));
  const vault = new IdentityVaultService(vaultDb, cipher, config.blindIndexKey);
  const passive = new PassiveDataService(db);
  const safety = new RedFlagService(db, notifier, cipher);
  const plans = new DailyPlanService(db, passive, safety);
  const wellbeing = new WellbeingService(db, passive);
  // TODO: cargar el cambio mínimo detectable (MDC) desde analytics.dim_measure.
  const clinicalExport = new ClinicalExportService(db, vault, {});
  return {
    db, vaultDb, cipher, vault, passive, safety, plans, wellbeing, clinicalExport,
    close: async () => {
      await Promise.all([db.$disconnect(), vaultDb.$disconnect()]);
    },
  };
}
