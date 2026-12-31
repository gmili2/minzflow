-- AlterTable
ALTER TABLE `cash_ops` ADD COLUMN `supplierId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `cash_ops_supplierId_idx` ON `cash_ops`(`supplierId`);

-- AddForeignKey
ALTER TABLE `cash_ops` ADD CONSTRAINT `cash_ops_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `suppliers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
