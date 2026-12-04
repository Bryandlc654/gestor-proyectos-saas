<?php
// api/app/project-docs.php - Documentos internos del proyecto (pestaña "Docs"). Solo equipo, nunca clientes.
// GET ?project_id=                         → listado + "Mencionado en" del proyecto
// GET ?project_id=&doc_id=                 → documento
// POST action=create, project_id, title, content (HTML)
// POST action=update, project_id, doc_id, title, content, revision
// POST action=delete, project_id, doc_id   → quien lo creó o quien gestiona la estructura del proyecto
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;

$projectId = (int)($_GET['project_id'] ?? $_POST['project_id'] ?? 0);
$stmt = getDB()->prepare('SELECT id, name FROM projects WHERE id = ? AND agency_id = ?');
$stmt->execute([$projectId, $agencyId]);
$project = $stmt->fetch(PDO::FETCH_ASSOC);
if ($role === Permissions::CLIENTE || $project === false || !canAccessProject($projectId, $userId, $role)) {
    appJson(['error' => 'No tienes acceso a los documentos de este proyecto.'], 403);
}

$service = projectDocService();
$docUrl = static fn(int $docId): string => '/app/projects/' . $projectId . '?tab=docs&doc=' . $docId;
// Solo se avisa a personas del equipo que pueden abrir el proyecto.
$canSee = static fn(int $targetUserId, string $targetRole): bool => $targetRole !== Permissions::CLIENTE && canAccessProject($projectId, $targetUserId, $targetRole);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    if (isset($_GET['doc_id'])) {
        appJson(['doc' => $service->get($projectId, (int)$_GET['doc_id'])]);
    }
    $visible = projectRepository()->visibleProjectIds($userId, $role);
    appJson([
        'docs' => $service->list($projectId),
        'backlinks' => mentionService()->backlinks($agencyId, 'project', $projectId, $role, $visible, moduleAllowed('wiki')),
        'canManage' => canManageProjectStructure($projectId, $userId, $role),
    ]);
}

$action = (string)($_POST['action'] ?? '');
$docId = (int)($_POST['doc_id'] ?? 0);
$title = (string)($_POST['title'] ?? '');
$content = (string)($_POST['content'] ?? '');

switch ($action) {
    case 'create':
        $docId = $service->create($projectId, $userId, $title, $content);
        $saved = $service->get($projectId, $docId);
        mentionService()->sync($agencyId, 'doc', $docId, $saved['html'], $userId, $saved['title'], $docUrl($docId), $canSee);
        activityRepository()->logByUser($userId, $projectId, 'doc.created', 'Creó el documento "' . $saved['title'] . '"');
        appJson(['success' => true, 'id' => $docId, 'message' => 'Documento creado.']);
    case 'update':
        $revision = $service->update($projectId, $docId, $userId, $title, $content, (int)($_POST['revision'] ?? 0));
        $saved = $service->get($projectId, $docId);
        mentionService()->sync($agencyId, 'doc', $docId, $saved['html'], $userId, $saved['title'], $docUrl($docId), $canSee);
        appJson(['success' => true, 'revision' => $revision, 'message' => 'Cambios guardados.']);
    case 'delete':
        if ($service->creatorOf($projectId, $docId) !== $userId && !canManageProjectStructure($projectId, $userId, $role)) {
            appJson(['error' => 'Solo quien creó el documento o quien gestiona el proyecto puede eliminarlo.'], 403);
        }
        $service->delete($projectId, $docId);
        mentionService()->clearSource('doc', $docId);
        activityRepository()->logByUser($userId, $projectId, 'doc.deleted', 'Eliminó un documento del proyecto');
        appJson(['success' => true, 'message' => 'Documento eliminado.']);
}

appJson(['error' => 'Acción no válida.'], 400);
