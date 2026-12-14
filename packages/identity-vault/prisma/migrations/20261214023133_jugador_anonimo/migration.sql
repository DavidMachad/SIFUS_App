-- AlterTable
ALTER TABLE "identities" ALTER COLUMN "emailBlindIndex" DROP NOT NULL,
ALTER COLUMN "emailCiphertext" DROP NOT NULL,
ALTER COLUMN "fullNameCiphertext" DROP NOT NULL;
