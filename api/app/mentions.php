<?php
// api/app/mentions.php - Menciones del editor por bloques (solo equipo).
// GET ?q=texto                      → sugerencias para el menú "@" (solo lo que el usuario puede ver)
// GET ?target=tipo:id               → documentos que mencionan ese elemento ("Mencionado en")
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Support\HtmlSanitizer;

if ($role === Permissions::CLIENTE) {
    appJson(['error' => 'No disponible.'], 403);
}

$service = mentionService();
$visible = projectRepository()->visibleProjectIds($userId, $role);

if (isset($_GET['target'])) {
    $parsed = HtmlSanitizer::parseMentionId((string)$_GET['target']);
    if ($parsed === null) {
        appJson(['error' => 'Elemento no válido.'], 422);
    }
    appJson(['items' => $service->backlinks($agencyId, $parsed['kind'], $parsed['id'], $role, $visible, moduleAllowed('wiki'))]);
}

appJson(['items' => $service->search($agencyId, $role, $visible, moduleAllowed('crm'), moduleAllowed('wiki'), mb_substr((string)($_GET['q'] ?? ''), 0, 80))]);
