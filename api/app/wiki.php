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
// Menciones: se registran tras guardar; solo se avisa a quien puede ver la página.
$syncMentions = static function (int $pageId) use ($service, $agencyId, $userId, $role): void {
    $page = $service->page($agencyId, $pageId, $role);
    $canSee = static fn(int $targetUserId, string $targetRole): bool => $targetRole !== Permissions::CLIENTE
        && ($page['visibility'] === 'team' || WikiService::isManager($targetRole));
    mentionService()->sync($agencyId, 'wiki', $pageId, $page['html'], $userId, $page['title'], '/app/wiki/' . $pageId, $canSee);
};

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
        $syncMentions($id);
        activityRepository()->logByUser($userId, null, 'wiki.created', 'Creó la página de wiki "' . trim((string)$_POST['title']) . '"');
        appJson(['success' => true, 'id' => $id, 'message' => 'Página creada.']);
    case 'update':
        $revision = $service->update($agencyId, $pageId, $userId, $role, $_POST);
        $syncMentions($pageId);
        appJson(['success' => true, 'revision' => $revision, 'message' => 'Cambios guardados.']);
    case 'delete':
        $service->delete($agencyId, $pageId, $userId, $role);
        mentionService()->clearSource('wiki', $pageId);
        appJson(['success' => true, 'message' => 'Página eliminada.']);
    case 'pin':
        $service->setPinned($agencyId, $pageId, $role, filter_var($_POST['pinned'] ?? false, FILTER_VALIDATE_BOOLEAN));
        appJson(['success' => true]);
    case 'move':
        $service->move($agencyId, $pageId, $role, (string)($_POST['direction'] ?? 'down') === 'up' ? 'up' : 'down');
        appJson(['success' => true]);
    case 'restore':
        $service->restore($agencyId, $pageId, (int)($_POST['revision_id'] ?? 0), $userId, $role);
        $syncMentions($pageId);
        appJson(['success' => true, 'message' => 'Versión restaurada.']);
    case 'preview':
        appJson(['html' => $service->preview((string)($_POST['content'] ?? ''))]);
    case 'seed':
        $count = $service->seedTemplates($agencyId, $userId, $role);
        // Las páginas de ejemplo no tienen menciones.
        appJson(['success' => true, 'message' => $count > 0 ? "Se crearon {$count} páginas de ejemplo." : 'La wiki ya tiene páginas.']);
}

appJson(['error' => 'Acción no válida.'], 400);
