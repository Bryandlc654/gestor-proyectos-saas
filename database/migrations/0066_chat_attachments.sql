-- Chat, fase C: archivos adjuntos en los mensajes.
-- Los archivos se guardan en uploads/chat/ (sin acceso directo) y se entregan por api/app/chat.php,
-- que comprueba que quien los pide puede leer el canal.

CREATE TABLE IF NOT EXISTS `chat_attachments` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `message_id` BIGINT NOT NULL,
    `channel_id` INT NOT NULL,
    `user_id` INT NULL,
    `stored_name` VARCHAR(80) NOT NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `size` INT UNSIGNED NOT NULL DEFAULT 0,
    `mime` VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY `idx_chat_attachments_message` (`message_id`),
    KEY `idx_chat_attachments_channel` (`channel_id`),
    CONSTRAINT `fk_chat_attachments_message` FOREIGN KEY (`message_id`) REFERENCES `chat_messages` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_chat_attachments_channel` FOREIGN KEY (`channel_id`) REFERENCES `chat_channels` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_chat_attachments_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
