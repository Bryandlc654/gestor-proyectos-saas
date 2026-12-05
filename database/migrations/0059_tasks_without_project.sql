-- 0059_tasks_without_project: el proyecto de una tarea pasa a ser opcional desde el módulo de Tareas.
-- Una tarea sin proyecto ("tarea general") pertenece a una agencia (agency_id) y la ven su creador
-- (created_by), sus responsables y los administradores de esa agencia.
-- En las tareas con proyecto, la agencia sigue saliendo del proyecto (agency_id puede quedar NULL). Idempotente.

ALTER TABLE `tasks` MODIFY COLUMN `project_id` INT NULL;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'tasks' AND column_name = 'agency_id'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tasks` ADD COLUMN `agency_id` INT NULL AFTER `project_id`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'tasks' AND column_name = 'created_by'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tasks` ADD COLUMN `created_by` INT NULL AFTER `agency_id`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.statistics
            WHERE table_schema = DATABASE() AND table_name = 'tasks' AND index_name = 'idx_tasks_agency_general'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tasks` ADD INDEX `idx_tasks_agency_general` (`agency_id`, `project_id`)'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.table_constraints
            WHERE constraint_schema = DATABASE() AND table_name = 'tasks' AND constraint_name = 'fk_tasks_agency'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tasks` ADD CONSTRAINT `fk_tasks_agency` FOREIGN KEY (`agency_id`) REFERENCES `agencies` (`id`) ON DELETE CASCADE'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.table_constraints
            WHERE constraint_schema = DATABASE() AND table_name = 'tasks' AND constraint_name = 'fk_tasks_created_by'),
    'SET @migration_noop = 1',
    'ALTER TABLE `tasks` ADD CONSTRAINT `fk_tasks_created_by` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
