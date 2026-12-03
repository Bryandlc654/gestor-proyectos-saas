<?php
// api/app/wiki.php - Wiki interna de la agencia (equipo; nunca clientes).
// GET                         → árbol de páginas
// GET ?page_id=               → página (Markdown + HTML seguro)
// GET ?q=                     → búsqueda
// GET ?revisions=page_id      → historial
// POST action=create | update (page_id, revision) | delete | pin | move | restore | preview | seed
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Service\WikiService;

if ($role === Permissions::CLIENTE || !moduleAllowed('wiki')) {
    appJson(['error' => 'No tienes acceso a la wiki.'], 403);
}

$service = wikiService();

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    if (isset($_GET['page_id'])) {
        appJson(['page' => $service->page($agencyId, (int)$_GET['page_id'], $role)]);
    }
    if (isset($_GET['revisions'])) {
        appJson(['revisions' => $service->revisions($agencyId, (int)$_GET['revisions'], $role)]);
    }
    if (isset($_GET['q'])) {
        appJson(['results' => $service->search($agencyId, $role, (string)$_GET['q'])]);
    }
    appJson(['pages' => $service->tree($agencyId, $role), 'canManage' => WikiService::isManager($role)]);
}

$action = (string)($_POST['action'] ?? '');
$pageId = (int)($_POST['page_id'] ?? 0);

switch ($action) {
    case 'create':
        $id = $service->create($agencyId, $userId, $role, $_POST);
        activityRepository()->logByUser($userId, null, 'wiki.created', 'Creó la página de wiki "' . trim((string)$_POST['title']) . '"');
        appJson(['success' => true, 'id' => $id, 'message' => 'Página creada.']);
    case 'update':
        $revision = $service->update($agencyId, $pageId, $userId, $role, $_POST);
        appJson(['success' => true, 'revision' => $revision, 'message' => 'Cambios guardados.']);
    case 'delete':
        $service->delete($agencyId, $pageId, $userId, $role);
        appJson(['success' => true, 'message' => 'Página eliminada.']);
    case 'pin':
        $service->setPinned($agencyId, $pageId, $role, filter_var($_POST['pinned'] ?? false, FILTER_VALIDATE_BOOLEAN));
        appJson(['success' => true]);
    case 'move':
        $service->move($agencyId, $pageId, $role, (string)($_POST['direction'] ?? 'down') === 'up' ? 'up' : 'down');
        appJson(['success' => true]);
    case 'restore':
        $service->restore($agencyId, $pageId, (int)($_POST['revision_id'] ?? 0), $userId, $role);
        appJson(['success' => true, 'message' => 'Versión restaurada.']);
    case 'preview':
        appJson(['html' => $service->preview((string)($_POST['content'] ?? ''))]);
    case 'seed':
        $count = $service->seedTemplates($agencyId, $userId, $role);
        appJson(['success' => true, 'message' => $count > 0 ? "Se crearon {$count} páginas de ejemplo." : 'La wiki ya tiene páginas.']);
}

appJson(['error' => 'Acción no válida.'], 400);
