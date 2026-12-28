-- AlterTable
ALTER TABLE `clients` ADD COLUMN `salesRep` VARCHAR(120) NULL,
    ADD COLUMN `status` VARCHAR(60) NULL;

-- CreateIndex
CREATE INDEX `clients_tenantId_salesRep_idx` ON `clients`(`tenantId`, `salesRep`);

