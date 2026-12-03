-- 0050_credential_vault: bóveda de accesos (usuario, contraseña y enlace de aplicaciones y plataformas).
-- La contraseña y las notas se guardan cifradas con AES-256-GCM (App\Security\SecretBox); la clave vive
-- fuera de la base de datos (VAULT_KEY en .env). key_version permite rotar la clave sin perder datos.
CREATE TABLE IF NOT EXISTS `vault_entries` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `project_id` INT NULL,
    `title` VARCHAR(150) NOT NULL,
    `category` VARCHAR(40) NOT NULL DEFAULT 'otro',
    `url` VARCHAR(500) NULL,
    `username` VARCHAR(255) NULL,
    `password_cipher` TEXT NULL,
    `notes_cipher` MEDIUMTEXT NULL,
    `key_version` SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    `visibility` ENUM('team', 'managers', 'private') NOT NULL DEFAULT 'team',
    `created_by` INT NULL,
    `updated_by` INT NULL,
    `password_changed_at` DATETIME NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_vault_agency_title` (`agency_id`, `title`),
    INDEX `idx_vault_agency_category` (`agency_id`, `category`),
    INDEX `idx_vault_project` (`project_id`),
    INDEX `idx_vault_key_version` (`key_version`),
    CONSTRAINT `fk_vault_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vault_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_vault_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_vault_updated_by` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Auditoría: quién creó, editó, reveló, copió o eliminó cada acceso. entry_title conserva el nombre
-- aunque la entrada se elimine. Nunca se guarda el secreto aquí.
CREATE TABLE IF NOT EXISTS `vault_access_log` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `entry_id` INT NULL,
    `entry_title` VARCHAR(150) NOT NULL,
    `user_id` INT NULL,
    `action` VARCHAR(20) NOT NULL,
    `ip` VARCHAR(45) NULL,
    `user_agent` VARCHAR(255) NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_vault_log_agency` (`agency_id`, `created_at`),
    INDEX `idx_vault_log_entry` (`entry_id`, `created_at`),
    INDEX `idx_vault_log_user_action` (`user_id`, `action`, `created_at`),
    CONSTRAINT `fk_vault_log_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_vault_log_entry` FOREIGN KEY (`entry_id`) REFERENCES `vault_entries` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_vault_log_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
