-- 0062_comment_edited_at: fecha de la última edición de un comentario, para mostrar "(editado)". Idempotente.

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'comments' AND column_name = 'edited_at'),
    'SET @migration_noop = 1',
    'ALTER TABLE `comments` ADD COLUMN `edited_at` DATETIME NULL AFTER `created_at`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
