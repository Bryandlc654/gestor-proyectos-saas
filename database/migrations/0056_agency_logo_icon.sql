-- 0056_agency_logo_icon: segunda versión del logo de la agencia (icono cuadrado) para el menú lateral cerrado.

SET @migration_sql = IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'agencies'
              AND column_name = 'logo_icon'),
    'SET @migration_noop = 1',
    'ALTER TABLE `agencies` ADD COLUMN `logo_icon` VARCHAR(255) NULL AFTER `logo`'
);
PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;
