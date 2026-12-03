-- 0051_client_approvals: aprobaciones de entregables por parte del cliente.
-- Una solicitud tiene versiones (archivo y/o enlace) y un historial inmutable de eventos
-- (envío, aprobación, petición de cambios, comentarios) que sirve de constancia.
CREATE TABLE IF NOT EXISTS `approval_requests` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `project_id` INT NOT NULL,
    `task_id` INT NULL,
    `title` VARCHAR(180) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('pending', 'approved', 'changes_requested', 'cancelled') NOT NULL DEFAULT 'pending',
    `current_version` INT NOT NULL DEFAULT 1,
    `due_date` DATE NULL,
    `created_by` INT NULL,
    `decided_by` INT NULL,
    `decided_at` DATETIME NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_approvals_project` (`project_id`, `status`, `updated_at`),
    INDEX `idx_approvals_agency` (`agency_id`, `status`, `due_date`),
    INDEX `idx_approvals_task` (`task_id`),
    CONSTRAINT `fk_approvals_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_approvals_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_approvals_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_approvals_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_approvals_decider` FOREIGN KEY (`decided_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `approval_versions` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `request_id` INT NOT NULL,
    `version_number` INT NOT NULL,
    `note` TEXT NULL,
    `link_url` VARCHAR(500) NULL,
    `original_name` VARCHAR(255) NULL,
    `stored_name` VARCHAR(255) NULL,
    `file_size` INT NULL,
    `file_type` VARCHAR(100) NULL,
    `created_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_approval_version` (`request_id`, `version_number`),
    CONSTRAINT `fk_approval_versions_request` FOREIGN KEY (`request_id`) REFERENCES `approval_requests` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_approval_versions_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `approval_events` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `request_id` INT NOT NULL,
    `version_number` INT NOT NULL,
    `user_id` INT NULL,
    `user_name` VARCHAR(150) NULL,
    `action` VARCHAR(30) NOT NULL,
    `comment` TEXT NULL,
    `on_behalf` TINYINT(1) NOT NULL DEFAULT 0,
    `ip` VARCHAR(45) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_approval_events_request` (`request_id`, `id`),
    CONSTRAINT `fk_approval_events_request` FOREIGN KEY (`request_id`) REFERENCES `approval_requests` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_approval_events_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
