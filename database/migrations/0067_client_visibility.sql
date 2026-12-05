-- 0067_client_visibility: qué ve el cliente. Idempotente.
-- tasks.client_hidden = 1: tarea interna (oculta al cliente, igual que sus subtareas).
-- project_files/project_links.client_visible = 1: compartido con el cliente (por defecto, no).

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'tasks' AND column_name = 'client_hidden'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tasks` ADD COLUMN `client_hidden` TINYINT(1) NOT NULL DEFAULT 0 COMMENT ''Tarea interna: el cliente no la ve (ni sus subtareas)'''
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'project_files' AND column_name = 'client_visible'),
    'SET @migration_noop = 1',
    'ALTER TABLE `project_files` ADD COLUMN `client_visible` TINYINT(1) NOT NULL DEFAULT 0 COMMENT ''Archivo compartido con el cliente'''
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'project_links' AND column_name = 'client_visible'),
    'SET @migration_noop = 1',
    'ALTER TABLE `project_links` ADD COLUMN `client_visible` TINYINT(1) NOT NULL DEFAULT 0 COMMENT ''Enlace compartido con el cliente'''
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
