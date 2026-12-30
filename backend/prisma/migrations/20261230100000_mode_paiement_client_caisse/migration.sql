-- AlterTable
ALTER TABLE `documents` ADD COLUMN `payMethod` ENUM('ESPECES', 'CHEQUE', 'VIREMENT', 'CARTE', 'EFFET') NULL;

-- AlterTable
ALTER TABLE `cash_ops` ADD COLUMN `clientId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `cash_ops_clientId_idx` ON `cash_ops`(`clientId`);

-- AddForeignKey
ALTER TABLE `cash_ops` ADD CONSTRAINT `cash_ops_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
