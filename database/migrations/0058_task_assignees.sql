-- 0058_task_assignees: una tarea puede tener varios responsables.
-- tasks.assigned_user_id se conserva como responsable principal (el primero de la lista) para los
-- informes, exportaciones, recordatorios y plantillas que solo manejan uno. Idempotente.

CREATE TABLE IF NOT EXISTS `task_assignees` (
    `task_id` INT NOT NULL,
    `user_id` INT NOT NULL,
    `position` SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`task_id`, `user_id`),
    INDEX `idx_task_assignees_user` (`user_id`),
    CONSTRAINT `fk_task_assignees_task` FOREIGN KEY (`task_id`) REFERENCES `tasks` (`id`) ON DELETE CASCADE,
    CONSTRAINT `fk_task_assignees_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Las tareas existentes conservan su responsable como único (y principal) asignado.
INSERT IGNORE INTO `task_assignees` (`task_id`, `user_id`, `position`)
SELECT `id`, `assigned_user_id`, 0 FROM `tasks` WHERE `assigned_user_id` IS NOT NULL;
