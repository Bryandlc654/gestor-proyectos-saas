-- 0063_ticket_reply_edited_at: fecha de la última edición de una respuesta de ticket, para mostrar "(editado)". Idempotente.

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'ticket_replies' AND column_name = 'edited_at'),
    'SET @migration_noop = 1',
    'ALTER TABLE `ticket_replies` ADD COLUMN `edited_at` DATETIME NULL AFTER `created_at`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
