-- 0061_rich_tickets: la descripción de los tickets y sus respuestas pueden escribirse con el editor
-- enriquecido. 'html' = HTML saneado (App\Support\HtmlSanitizer); lo existente y lo que llega por la
-- API pública queda como 'text'. Idempotente.

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'tickets' AND column_name = 'description_format'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tickets` ADD COLUMN `description_format` ENUM(''text'', ''html'') NOT NULL DEFAULT ''text'' AFTER `description`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'ticket_replies' AND column_name = 'message_format'),
    'SET @migration_noop = 1',
    'ALTER TABLE `ticket_replies` ADD COLUMN `message_format` ENUM(''text'', ''html'') NOT NULL DEFAULT ''text'' AFTER `message`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
