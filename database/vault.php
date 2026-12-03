<?php
// database/vault.php - Mantenimiento de la clave de la bóveda de accesos (solo CLI).
//
// Uso:
//   php database/vault.php --generate-key   Genera una clave nueva para VAULT_KEY (no toca nada)
//   php database/vault.php --status         Comprueba la configuración y cuenta entradas por versión de clave
//   php database/vault.php --rotate         Re-cifra con la clave actual las entradas de versiones anteriores
//
// Rotación de la clave:
//   1. Mueve la clave actual a VAULT_PREVIOUS_KEYS con su versión:   VAULT_PREVIOUS_KEYS=1:base64:...
//   2. Pon la nueva clave en VAULT_KEY y súbele la versión:           VAULT_KEY=base64:...  VAULT_KEY_VERSION=2
//   3. Ejecuta --rotate. Cuando --status no muestre entradas antiguas, ya puedes retirar la clave vieja.
//
// IMPORTANTE: sin VAULT_KEY las contraseñas guardadas no se pueden recuperar. Guarda una copia de la
// clave en un lugar seguro, fuera del servidor y fuera de las copias de la base de datos.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../config/app.php';

use App\Security\SecretBox;

$args = array_slice($argv, 1);

if (in_array('--generate-key', $args, true)) {
    echo SecretBox::generateKey() . "\n";
    exit(0);
}

$vault = vaultService();
if (!$vault->isConfigured()) {
    fwrite(STDERR, "La bóveda no está configurada: añade VAULT_KEY al .env (php database/vault.php --generate-key).\n");
    exit(1);
}

if (in_array('--rotate', $args, true)) {
    $count = $vault->reencryptAll();
    echo "Entradas re-cifradas con la clave actual: {$count}\n";
    exit(0);
}

$stats = $vault->keyVersionStats();
echo "Bóveda configurada. Clave actual: versión " . (int)(env('VAULT_KEY_VERSION') ?: 1) . "\n";
if ($stats === []) {
    echo "Sin entradas todavía.\n";
}
foreach ($stats as $version => $total) {
    echo "  versión {$version}: {$total} entradas\n";
}
