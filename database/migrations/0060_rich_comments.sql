-- 0060_rich_comments: los comentarios (notas del proyecto, sus respuestas y comentarios de tarea) pueden
-- escribirse con el editor enriquecido. 'html' = HTML saneado (App\Support\HtmlSanitizer); los antiguos
-- quedan como 'text' (texto plano que se escapa al mostrarlo). Idempotente.

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'comments' AND column_name = 'content_format'),
    'SET @migration_noop = 1',
    'ALTER TABLE `comments` ADD COLUMN `content_format` ENUM(''text'', ''html'') NOT NULL DEFAULT ''text'' AFTER `content`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
