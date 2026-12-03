-- 0055_nps_surveys: encuestas de satisfacción (Net Promoter Score).
-- Cada destinatario recibe un enlace con un token aleatorio; en la base solo se guarda su hash SHA-256.
CREATE TABLE IF NOT EXISTS `nps_settings` (
    `agency_id` INT NOT NULL PRIMARY KEY,
    `auto_on_complete` TINYINT(1) NOT NULL DEFAULT 1,
    `question` VARCHAR(255) NULL,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT `fk_nps_settings_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `nps_surveys` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `project_id` INT NULL,
    `user_id` INT NULL,
    `recipient_name` VARCHAR(150) NULL,
    `recipient_email` VARCHAR(150) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `trigger_type` ENUM('project_completed', 'manual') NOT NULL DEFAULT 'manual',
    `question` VARCHAR(255) NULL,
    `score` TINYINT UNSIGNED NULL,
    `comment` TEXT NULL,
    `sent_at` DATETIME NULL,
    `responded_at` DATETIME NULL,
    `expires_at` DATETIME NOT NULL,
    `created_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_nps_token` (`token_hash`),
    INDEX `idx_nps_agency` (`agency_id`, `responded_at`),
    INDEX `idx_nps_agency_created` (`agency_id`, `created_at`),
    INDEX `idx_nps_project_email` (`project_id`, `recipient_email`),
    CONSTRAINT `fk_nps_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_nps_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_nps_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_nps_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
