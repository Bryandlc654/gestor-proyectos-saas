-- 0052_recurring_retainers: contratos recurrentes (fee mensual, trimestral o anual).
-- Cada periodo genera una factura (vía InvoiceService) y, opcionalmente, las tareas tipo en el proyecto.
-- La clave única (retainer_id, period_start) garantiza que un periodo nunca se facture dos veces.
CREATE TABLE IF NOT EXISTS `retainers` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `client_name` VARCHAR(150) NULL,
    `crm_company_id` INT NULL,
    `project_id` INT NULL,
    `amount` DECIMAL(12,2) NOT NULL,
    `currency` VARCHAR(10) NOT NULL DEFAULT 'USD',
    `frequency` ENUM('monthly', 'quarterly', 'yearly') NOT NULL DEFAULT 'monthly',
    `billing_day` TINYINT UNSIGNED NOT NULL DEFAULT 1,
    `start_date` DATE NOT NULL,
    `end_date` DATE NULL,
    `next_run_date` DATE NULL,
    `due_days` SMALLINT UNSIGNED NOT NULL DEFAULT 15,
    `auto_invoice` TINYINT(1) NOT NULL DEFAULT 1,
    `auto_tasks` TINYINT(1) NOT NULL DEFAULT 0,
    `scope` TEXT NULL,
    `status` ENUM('active', 'paused', 'ended') NOT NULL DEFAULT 'active',
    `created_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_retainers_due` (`status`, `next_run_date`),
    INDEX `idx_retainers_agency` (`agency_id`, `status`, `next_run_date`),
    INDEX `idx_retainers_project` (`project_id`),
    CONSTRAINT `fk_retainers_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_retainers_company` FOREIGN KEY (`crm_company_id`) REFERENCES `crm_companies` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_retainers_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_retainers_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `retainer_tasks` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `retainer_id` INT NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `priority` VARCHAR(20) NOT NULL DEFAULT 'media',
    `due_offset_days` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `assigned_user_id` INT NULL,
    `sort_order` INT NOT NULL DEFAULT 0,
    INDEX `idx_retainer_tasks` (`retainer_id`, `sort_order`),
    CONSTRAINT `fk_retainer_tasks_retainer` FOREIGN KEY (`retainer_id`) REFERENCES `retainers` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_retainer_tasks_user` FOREIGN KEY (`assigned_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `retainer_periods` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `retainer_id` INT NOT NULL,
    `period_start` DATE NOT NULL,
    `period_end` DATE NOT NULL,
    `invoice_id` INT NULL,
    `tasks_created` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `generated_by` INT NULL,
    `generated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_retainer_period` (`retainer_id`, `period_start`),
    INDEX `idx_retainer_periods_invoice` (`invoice_id`),
    CONSTRAINT `fk_retainer_periods_retainer` FOREIGN KEY (`retainer_id`) REFERENCES `retainers` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_retainer_periods_invoice` FOREIGN KEY (`invoice_id`) REFERENCES `invoices` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_retainer_periods_user` FOREIGN KEY (`generated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
