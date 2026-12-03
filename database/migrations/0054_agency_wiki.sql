-- 0054_agency_wiki: wiki interna de la agencia (procesos, guías, checklists).
-- Páginas en árbol (parent_id), contenido Markdown e historial de revisiones para restaurar.
-- `revision` permite detectar ediciones simultáneas (bloqueo optimista).
CREATE TABLE IF NOT EXISTS `wiki_pages` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `agency_id` INT NOT NULL,
    `parent_id` INT NULL,
    `title` VARCHAR(180) NOT NULL,
    `content` MEDIUMTEXT NULL,
    `visibility` ENUM('team', 'managers') NOT NULL DEFAULT 'team',
    `pinned` TINYINT(1) NOT NULL DEFAULT 0,
    `sort_order` INT NOT NULL DEFAULT 0,
    `revision` INT UNSIGNED NOT NULL DEFAULT 1,
    `created_by` INT NULL,
    `updated_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX `idx_wiki_tree` (`agency_id`, `parent_id`, `sort_order`),
    INDEX `idx_wiki_updated` (`agency_id`, `updated_at`),
    CONSTRAINT `fk_wiki_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_wiki_parent` FOREIGN KEY (`parent_id`) REFERENCES `wiki_pages` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_wiki_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
    CONSTRAINT `fk_wiki_editor` FOREIGN KEY (`updated_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wiki_revisions` (
    `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
    `page_id` INT NOT NULL,
    `revision` INT UNSIGNED NOT NULL,
    `title` VARCHAR(180) NOT NULL,
    `content` MEDIUMTEXT NULL,
    `edited_by` INT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX `idx_wiki_rev_page` (`page_id`, `revision`),
    CONSTRAINT `fk_wiki_rev_page` FOREIGN KEY (`page_id`) REFERENCES `wiki_pages` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_wiki_rev_user` FOREIGN KEY (`edited_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
