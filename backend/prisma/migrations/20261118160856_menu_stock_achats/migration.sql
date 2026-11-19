-- AlterTable
ALTER TABLE `documents` ADD COLUMN `warehouseId` VARCHAR(191) NULL,
    MODIFY `type` ENUM('DEVIS', 'BL', 'FACTURE', 'AVOIR', 'BC', 'DP', 'BR', 'FA', 'RF') NOT NULL;

-- AlterTable
ALTER TABLE `stock_movements` ADD COLUMN `voucherId` VARCHAR(191) NULL,
    ADD COLUMN `warehouseId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `warehouses` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `city` VARCHAR(80) NULL,
    `address` VARCHAR(255) NULL,
    `isDefault` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `warehouses_tenantId_name_key`(`tenantId`, `name`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_stocks` (
    `productId` VARCHAR(191) NOT NULL,
    `warehouseId` VARCHAR(191) NOT NULL,
    `qty` DECIMAL(12, 3) NOT NULL DEFAULT 0,

    INDEX `product_stocks_warehouseId_idx`(`warehouseId`),
    PRIMARY KEY (`productId`, `warehouseId`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_vouchers` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(12) NOT NULL,
    `number` VARCHAR(30) NOT NULL,
    `date` DATE NOT NULL,
    `warehouseId` VARCHAR(191) NOT NULL,
    `toWarehouseId` VARCHAR(191) NULL,
    `note` VARCHAR(255) NULL,
    `userId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_vouchers_tenantId_type_date_idx`(`tenantId`, `type`, `date`),
    UNIQUE INDEX `stock_vouchers_tenantId_number_key`(`tenantId`, `number`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_voucher_lines` (
    `id` VARCHAR(191) NOT NULL,
    `voucherId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `qty` DECIMAL(12, 3) NOT NULL,
    `before` DECIMAL(12, 3) NULL,
    `delta` DECIMAL(12, 3) NOT NULL,

    INDEX `stock_voucher_lines_voucherId_idx`(`voucherId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `expense_categories` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(60) NOT NULL,

    UNIQUE INDEX `expense_categories_tenantId_name_key`(`tenantId`, `name`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `stock_movements_warehouseId_idx` ON `stock_movements`(`warehouseId`);

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `warehouses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_stocks` ADD CONSTRAINT `product_stocks_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_stocks` ADD CONSTRAINT `product_stocks_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `warehouses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_vouchers` ADD CONSTRAINT `stock_vouchers_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_voucher_lines` ADD CONSTRAINT `stock_voucher_lines_voucherId_fkey` FOREIGN KEY (`voucherId`) REFERENCES `stock_vouchers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_voucher_lines` ADD CONSTRAINT `stock_voucher_lines_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expense_categories` ADD CONSTRAINT `expense_categories_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Données existantes : un « Dépôt principal » par entreprise, qui reçoit tout le stock actuel et l'historique.
INSERT INTO `warehouses` (`id`, `tenantId`, `name`, `isDefault`)
  SELECT REPLACE(UUID(), '-', ''), `id`, 'Dépôt principal', true FROM `tenants`;
INSERT INTO `product_stocks` (`productId`, `warehouseId`, `qty`)
  SELECT p.`id`, w.`id`, p.`stock` FROM `products` p JOIN `warehouses` w ON w.`tenantId` = p.`tenantId` AND w.`isDefault` = true
  WHERE p.`isService` = false AND p.`stock` <> 0;
UPDATE `stock_movements` m JOIN `warehouses` w ON w.`tenantId` = m.`tenantId` AND w.`isDefault` = true SET m.`warehouseId` = w.`id`;

-- Catégories de dépenses déjà utilisées.
INSERT INTO `expense_categories` (`id`, `tenantId`, `name`)
  SELECT REPLACE(UUID(), '-', ''), t.`tenantId`, t.`category` FROM (SELECT DISTINCT `tenantId`, `category` FROM `expenses`) t;
