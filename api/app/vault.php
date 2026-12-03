<?php
// api/app/vault.php - Bóveda de accesos (usuario, contraseña y enlace de aplicaciones y plataformas).
// GET  ?q=&category=&project_id=          → listado SIN secretos + catálogos
// GET  ?action=log[&entry_id=N]            → registro de auditoría (solo administradores)
// POST action=reveal, entry_id, purpose    → devuelve contraseña y notas (auditado, con límite)
// POST action=create | update | delete     → gestión de entradas
// La lógica y las reglas de visibilidad viven en App\Service\VaultService.
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Service\VaultService;

if ($role === Permissions::CLIENTE || !moduleAllowed('vault')) {
    appJson(['error' => 'No tienes acceso a la bóveda de accesos.'], 403);
}

$vault = vaultService();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$visibleProjectIds = projectRepository()->visibleProjectIds($userId, $role);

if ($method === 'GET' && ($_GET['action'] ?? '') === 'log') {
    if ($role !== Permissions::ADMIN) {
        appJson(['error' => 'Solo los administradores pueden ver el registro de la bóveda.'], 403);
    }
    $entryId = (int)($_GET['entry_id'] ?? 0);
    appJson(['log' => $vault->accessLog($agencyId, $entryId > 0 ? $entryId : null)]);
}

if ($method === 'GET') {
    $projectFilter = (string)($_GET['project_id'] ?? '');
    $entries = $vault->list($agencyId, $userId, $role, $visibleProjectIds, [
        'q' => mb_substr((string)($_GET['q'] ?? ''), 0, 100),
        'category' => (string)($_GET['category'] ?? ''),
        'project_id' => $projectFilter === 'none' ? -1 : (int)$projectFilter,
    ]);

    // Proyectos de la agencia que el usuario puede vincular a un acceso.
    $db = getDB();
    if (VaultService::isManager($role)) {
        $stmt = $db->prepare('SELECT id, name, color FROM projects WHERE agency_id = ? AND archived_at IS NULL ORDER BY name');
        $stmt->execute([$agencyId]);
    } elseif ($visibleProjectIds !== []) {
        $in = implode(',', array_fill(0, count($visibleProjectIds), '?'));
        $stmt = $db->prepare("SELECT id, name, color FROM projects WHERE agency_id = ? AND archived_at IS NULL AND id IN ($in) ORDER BY name");
        $stmt->execute([$agencyId, ...array_map('intval', $visibleProjectIds)]);
    }
    $projects = isset($stmt) ? array_map(static fn(array $row): array => [
        'id' => (int)$row['id'],
        'name' => $row['name'],
        'color' => $row['color'] ?: '#0E66FF',
    ], $stmt->fetchAll(PDO::FETCH_ASSOC)) : [];

    appJson([
        'configured' => $vault->isConfigured(),
        'entries' => $entries,
        'categories' => VaultService::CATEGORIES,
        'visibilities' => VaultService::VISIBILITIES,
        'projects' => $projects,
        'canRestrictToManagers' => VaultService::isManager($role),
        'canViewLog' => $role === Permissions::ADMIN,
    ]);
}

appMethod('POST');

$action = (string)($_POST['action'] ?? '');
$entryId = (int)($_POST['entry_id'] ?? 0);

if ($action === 'reveal') {
    appJson($vault->reveal($agencyId, $entryId, $userId, $role, $visibleProjectIds, (string)($_POST['purpose'] ?? 'reveal')));
}

if ($action === 'create') {
    $id = $vault->create($agencyId, $userId, $role, $visibleProjectIds, $_POST);
    appJson(['success' => true, 'id' => $id, 'message' => 'Acceso guardado en la bóveda.']);
}

if ($action === 'update') {
    $vault->update($agencyId, $entryId, $userId, $role, $visibleProjectIds, $_POST);
    appJson(['success' => true, 'message' => 'Acceso actualizado.']);
}

if ($action === 'delete') {
    $vault->delete($agencyId, $entryId, $userId, $role, $visibleProjectIds);
    appJson(['success' => true, 'message' => 'Acceso eliminado.']);
}

appJson(['error' => 'Acción no válida'], 400);
