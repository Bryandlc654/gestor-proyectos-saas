-- 0065_chat: chat del equipo (canales públicos, privados, de proyecto y mensajes directos).
-- La fuente de verdad del chat es esta base; el servidor de tiempo real (VPS) solo reparte avisos.
-- Idempotente (CREATE TABLE IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS `chat_channels` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `type` ENUM('public', 'private', 'project', 'dm') NOT NULL,
    -- Solo en canales de proyecto (uno por proyecto)
    `project_id` INT NULL,
    -- Solo en mensajes directos: "idMenor:idMayor" (evita duplicar la conversación)
    `dm_key` VARCHAR(40) NULL,
    -- Solo en canales públicos y privados (único por agencia, sin distinguir mayúsculas ni tildes)
    `name` VARCHAR(80) NULL,
    `description` VARCHAR(255) NULL,
    `created_by` INT NULL,
    `archived_at` DATETIME NULL,
    `last_message_at` DATETIME NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_chat_channels_project` (`project_id`),
    UNIQUE KEY `uq_chat_channels_dm` (`agency_id`, `dm_key`),
    UNIQUE KEY `uq_chat_channels_name` (`agency_id`, `name`),
    KEY `idx_chat_channels_agency` (`agency_id`, `type`, `archived_at`),
    CONSTRAINT `fk_chat_channels_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_chat_channels_project` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_chat_channels_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `chat_channel_members` (
    `channel_id` INT NOT NULL,
    `user_id` INT NOT NULL,
    `role` ENUM('owner', 'member') NOT NULL DEFAULT 'member',
    -- Último mensaje leído: los no leídos son los mensajes posteriores de otras personas
    `last_read_message_id` BIGINT NOT NULL DEFAULT 0,
    `muted` TINYINT(1) NOT NULL DEFAULT 0,
    `joined_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`channel_id`, `user_id`),
    KEY `idx_chat_members_user` (`user_id`),
    CONSTRAINT `fk_chat_members_channel` FOREIGN KEY (`channel_id`) REFERENCES `chat_channels` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_chat_members_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `chat_messages` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `channel_id` INT NOT NULL,
    `user_id` INT NULL,
    `content` MEDIUMTEXT NOT NULL,
    `content_format` ENUM('text', 'html') NOT NULL DEFAULT 'html',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `edited_at` DATETIME NULL,
    -- Borrado lógico: el mensaje se oculta pero queda registrado
    `deleted_at` DATETIME NULL,
    KEY `idx_chat_messages_channel` (`channel_id`, `id`),
    KEY `idx_chat_messages_user_time` (`user_id`, `created_at`),
    CONSTRAINT `fk_chat_messages_channel` FOREIGN KEY (`channel_id`) REFERENCES `chat_channels` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_chat_messages_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
