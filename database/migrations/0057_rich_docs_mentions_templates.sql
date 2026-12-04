-- 0057_rich_docs_mentions_templates: editor por bloques (contenido HTML saneado), menciones entre
-- elementos y plantillas de página. Idempotente: los ALTER solo se aplican si falta la columna.

-- Formato del contenido: las páginas antiguas siguen en Markdown hasta que se editan.
SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'wiki_pages' AND column_name = 'content_format'),
    'SET @migration_noop = 1',
    'ALTER TABLE `wiki_pages` ADD COLUMN `content_format` ENUM(''markdown'', ''html'') NOT NULL DEFAULT ''markdown'' AFTER `content`, ADD COLUMN `search_text` MEDIUMTEXT NULL AFTER `content_format`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

UPDATE `wiki_pages` SET `search_text` = `content` WHERE `search_text` IS NULL;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'wiki_revisions' AND column_name = 'content_format'),
    'SET @migration_noop = 1',
    'ALTER TABLE `wiki_revisions` ADD COLUMN `content_format` ENUM(''markdown'', ''html'') NOT NULL DEFAULT ''markdown'' AFTER `content`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

-- Documentos de proyecto (la tabla existía sin uso): formato y revisión para el bloqueo optimista.
SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_docs' AND column_name = 'revision'),
    'SET @migration_noop = 1',
    'ALTER TABLE `project_docs` ADD COLUMN `content_format` ENUM(''markdown'', ''html'') NOT NULL DEFAULT ''html'' AFTER `content`, ADD COLUMN `search_text` MEDIUMTEXT NULL AFTER `content_format`, ADD COLUMN `revision` INT UNSIGNED NOT NULL DEFAULT 1 AFTER `search_text`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

-- Menciones (@): qué documento menciona a qué elemento. Permite "Mencionado en" y avisar a personas.
CREATE TABLE IF NOT EXISTS `mentions` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `source_type` ENUM('wiki', 'doc') NOT NULL,
    `source_id` INT NOT NULL,
    `target_type` ENUM('user', 'project', 'task', 'wiki', 'company', 'deal') NOT NULL,
    `target_id` INT NOT NULL,
    `created_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uq_mention` (`source_type`, `source_id`, `target_type`, `target_id`),
    INDEX `idx_mention_target` (`agency_id`, `target_type`, `target_id`),
    CONSTRAINT `fk_mention_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_mention_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Plantillas de página propias de la agencia (las predeterminadas viven en el código).
CREATE TABLE IF NOT EXISTS `doc_templates` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `description` VARCHAR(255) NULL,
    `scope` ENUM('wiki', 'doc', 'both') NOT NULL DEFAULT 'both',
    `content` MEDIUMTEXT NOT NULL,
    `created_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_doc_templates_agency` (`agency_id`, `scope`),
    CONSTRAINT `fk_doc_templates_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_doc_templates_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
