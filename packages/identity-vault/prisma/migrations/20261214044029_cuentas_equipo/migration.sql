-- AlterTable
ALTER TABLE "identities" ADD COLUMN     "passwordHash" TEXT,
ADD COLUMN     "passwordUpdatedAt" TIMESTAMP(3),
ALTER COLUMN "birthDateCiphertext" DROP NOT NULL;
