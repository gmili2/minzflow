-- AlterTable
ALTER TABLE `tenants` ADD COLUMN `staffEnabled` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `employees` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `cin` VARCHAR(20) NULL,
    `phone` VARCHAR(40) NULL,
    `position` VARCHAR(80) NULL,
    `hiredAt` DATE NULL,
    `payType` ENUM('JOUR', 'MOIS', 'HEURE') NOT NULL DEFAULT 'JOUR',
    `rate` INTEGER NOT NULL,
    `hoursPerDay` INTEGER NOT NULL DEFAULT 8,
    `restDays` VARCHAR(20) NOT NULL DEFAULT '0',
    `active` BOOLEAN NOT NULL DEFAULT true,
    `note` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `employees_tenantId_idx`(`tenantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `attendances` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `employeeId` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `status` ENUM('PRESENT', 'DEMI', 'ABSENT', 'CONGE', 'MALADIE', 'FERIE') NOT NULL,
    `overtime` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `note` VARCHAR(200) NULL,

    INDEX `attendances_tenantId_date_idx`(`tenantId`, `date`),
    UNIQUE INDEX `attendances_employeeId_date_key`(`employeeId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pay_adjusts` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `employeeId` VARCHAR(191) NOT NULL,
    `date` DATE NOT NULL,
    `kind` ENUM('AVANCE', 'PRIME', 'RETENUE') NOT NULL,
    `amount` INTEGER NOT NULL,
    `label` VARCHAR(200) NULL,
    `method` ENUM('ESPECES', 'CHEQUE', 'VIREMENT', 'CARTE', 'EFFET') NOT NULL DEFAULT 'ESPECES',
    `expenseId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `pay_adjusts_expenseId_key`(`expenseId`),
    INDEX `pay_adjusts_tenantId_employeeId_date_idx`(`tenantId`, `employeeId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payslips` (
    `id` VARCHAR(191) NOT NULL,
    `tenantId` VARCHAR(191) NOT NULL,
    `employeeId` VARCHAR(191) NOT NULL,
    `month` VARCHAR(7) NOT NULL,
    `gross` INTEGER NOT NULL,
    `bonuses` INTEGER NOT NULL,
    `deductions` INTEGER NOT NULL,
    `advances` INTEGER NOT NULL,
    `net` INTEGER NOT NULL,
    `detail` JSON NOT NULL,
    `paidAt` DATE NOT NULL,
    `method` ENUM('ESPECES', 'CHEQUE', 'VIREMENT', 'CARTE', 'EFFET') NOT NULL DEFAULT 'ESPECES',
    `expenseId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `payslips_expenseId_key`(`expenseId`),
    INDEX `payslips_tenantId_month_idx`(`tenantId`, `month`),
    UNIQUE INDEX `payslips_employeeId_month_key`(`employeeId`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attendances` ADD CONSTRAINT `attendances_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `attendances` ADD CONSTRAINT `attendances_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pay_adjusts` ADD CONSTRAINT `pay_adjusts_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pay_adjusts` ADD CONSTRAINT `pay_adjusts_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pay_adjusts` ADD CONSTRAINT `pay_adjusts_expenseId_fkey` FOREIGN KEY (`expenseId`) REFERENCES `expenses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_tenantId_fkey` FOREIGN KEY (`tenantId`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_expenseId_fkey` FOREIGN KEY (`expenseId`) REFERENCES `expenses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

