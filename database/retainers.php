<?php
// database/retainers.php - Genera los periodos vencidos de los contratos recurrentes (cron diario).
//
// Uso:
//   php database/retainers.php                Genera facturas y tareas de los periodos vencidos hasta hoy
//   php database/retainers.php --date=AAAA-MM-DD   Simula otra fecha de corte (no adelanta periodos futuros reales)
//
// Es seguro ejecutarlo varias veces: cada periodo solo se factura una vez (clave única por periodo).
// Si no hay cron, la app hace la misma comprobación una vez al día cuando alguien la usa.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../config/app.php';

$today = date('Y-m-d');
foreach (array_slice($argv, 1) as $arg) {
    if (str_starts_with($arg, '--date=') && preg_match('/^\d{4}-\d{2}-\d{2}$/', substr($arg, 7))) {
        $today = min(substr($arg, 7), date('Y-m-d'));
    }
}

$result = retainerService()->runDue(null, $today);
echo sprintf("Periodos: %d · Facturas: %d · Tareas: %d\n", $result['periods'], $result['invoices'], $result['tasks']);
foreach ($result['errors'] as $error) {
    fwrite(STDERR, "ERROR: {$error}\n");
}
exit($result['errors'] === [] ? 0 : 1);
