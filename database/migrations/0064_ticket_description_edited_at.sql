-- 0064_ticket_description_edited_at: fecha de la última edición de la descripción de un ticket desde la app,
-- para mostrar "(editado)". Idempotente.

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'tickets' AND column_name = 'description_edited_at'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tickets` ADD COLUMN `description_edited_at` DATETIME NULL AFTER `description_format`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
