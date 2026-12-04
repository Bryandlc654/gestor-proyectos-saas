<?php
// api/app/doc-templates.php - Plantillas de página (wiki y documentos de proyecto). Solo equipo.
// GET ?scope=wiki|doc|all                  → plantillas disponibles
// GET ?render=clave [&project_id=]         → título y contenido con las variables rellenadas
// POST action=save, name, description, scope, content   → nueva plantilla propia (admin y PM)
// POST action=delete, template_id                       → (admin y PM)
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;

if ($role === Permissions::CLIENTE) {
    appJson(['error' => 'No disponible.'], 403);
}

$service = docTemplateService();
$isManager = in_array($role, [Permissions::ADMIN, Permissions::PROJECT_MANAGER], true);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    if (isset($_GET['render'])) {
        $vars = [
            'fecha' => date('d/m/Y'),
            'autor' => (string)$user['name'],
            'agencia' => (string)($agency['name'] ?? ''),
            'proyecto' => '',
            'cliente' => '',
        ];
        $projectId = (int)($_GET['project_id'] ?? 0);
        if ($projectId > 0 && canAccessProject($projectId, $userId, $role)) {
            $stmt = getDB()->prepare('SELECT name, client_name FROM projects WHERE id = ? AND agency_id = ?');
            $stmt->execute([$projectId, $agencyId]);
            if ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
                $vars['proyecto'] = (string)$row['name'];
                $vars['cliente'] = (string)($row['client_name'] ?? '');
            }
        }
        appJson($service->render($agencyId, (string)$_GET['render'], $vars));
    }
    $scope = in_array($_GET['scope'] ?? '', ['wiki', 'doc'], true) ? (string)$_GET['scope'] : 'all';
    appJson(['templates' => $service->list($agencyId, $scope), 'canManage' => $isManager, 'variables' => \App\Service\DocTemplateService::VARIABLES]);
}

if (!$isManager) {
    appJson(['error' => 'Solo administradores y project managers gestionan plantillas.'], 403);
}

$action = (string)($_POST['action'] ?? '');
if ($action === 'save') {
    $id = $service->save($agencyId, $userId, (string)($_POST['name'] ?? ''), (string)($_POST['description'] ?? ''), (string)($_POST['scope'] ?? 'both'), (string)($_POST['content'] ?? ''));
    appJson(['success' => true, 'id' => $id, 'message' => 'Plantilla guardada.']);
}
if ($action === 'delete') {
    $service->delete($agencyId, (int)($_POST['template_id'] ?? 0));
    appJson(['success' => true, 'message' => 'Plantilla eliminada.']);
}

appJson(['error' => 'Acción no válida.'], 400);
