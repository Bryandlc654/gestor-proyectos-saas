<?php
// api/app/retainers.php - Contratos recurrentes (fee mensual, trimestral o anual).
// GET                                         → contratos, MRR por moneda y catálogos
// POST action=save [retainer_id]              → crea o actualiza (tasks = JSON de tareas tipo)
// POST action=status, retainer_id, status     → active | paused | ended
// POST action=run [retainer_id]               → genera ahora los periodos vencidos
// POST action=delete, retainer_id             → elimina el contrato (las facturas emitidas se conservan)
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Service\RetainerService;
use App\Support\Format;

if (!in_array($role, [Permissions::ADMIN, Permissions::PROJECT_MANAGER], true) || !moduleAllowed('retainers')) {
    appJson(['error' => 'No tienes acceso a los contratos recurrentes.'], 403);
}

$service = retainerService();
$db = getDB();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($method === 'GET') {
    $data = $service->list($agencyId);

    $stmt = $db->prepare('SELECT id, name, color FROM projects WHERE agency_id = ? AND archived_at IS NULL ORDER BY name');
    $stmt->execute([$agencyId]);
    $projects = array_map(static fn(array $row): array => ['id' => (int)$row['id'], 'name' => $row['name'], 'color' => $row['color'] ?: '#0E66FF'], $stmt->fetchAll(PDO::FETCH_ASSOC));

    $stmt = $db->prepare('SELECT id, name FROM crm_companies WHERE agency_id = ? ORDER BY name LIMIT 1000');
    $stmt->execute([$agencyId]);
    $companies = array_map(static fn(array $row): array => ['id' => (int)$row['id'], 'name' => $row['name']], $stmt->fetchAll(PDO::FETCH_ASSOC));

    $stmt = $db->prepare("SELECT id, name FROM users WHERE agency_id = ? AND role <> 'cliente' ORDER BY name");
    $stmt->execute([$agencyId]);
    $users = array_map(static fn(array $row): array => ['id' => (int)$row['id'], 'name' => $row['name']], $stmt->fetchAll(PDO::FETCH_ASSOC));

    appJson([
        'retainers' => $data['retainers'],
        'mrr' => $data['mrr'],
        'projects' => $projects,
        'companies' => $companies,
        'users' => $users,
        'frequencies' => array_map(static fn(array $f): string => $f['label'], RetainerService::FREQUENCIES),
        'currencies' => Format::CURRENCIES,
        'today' => date('Y-m-d'),
    ]);
}

appMethod('POST');
$action = (string)($_POST['action'] ?? '');
$retainerId = (int)($_POST['retainer_id'] ?? 0);

if ($action === 'save') {
    $id = $service->save($agencyId, $userId, $retainerId > 0 ? $retainerId : null, $_POST);
    // Si el contrato empieza en el pasado o hoy, se generan ya los periodos vencidos.
    $run = $service->generateDue($id, date('Y-m-d'), $userId);
    $message = $retainerId > 0 ? 'Contrato actualizado.' : 'Contrato creado.';
    if ($run['periods'] > 0) {
        $message .= ' Se generaron ' . $run['periods'] . ' periodo(s)' . ($run['invoices'] > 0 ? ' con ' . $run['invoices'] . ' factura(s)' : '') . '.';
    }
    if ($run['errors'] !== []) {
        $message .= ' Atención: ' . implode(' ', $run['errors']);
    }
    appJson(['success' => true, 'id' => $id, 'message' => $message]);
}

if ($action === 'status') {
    $service->setStatus($agencyId, $retainerId, (string)($_POST['status'] ?? ''));
    appJson(['success' => true, 'message' => 'Estado del contrato actualizado.']);
}

if ($action === 'run') {
    $run = $service->runDue($agencyId, date('Y-m-d'), $userId);
    $message = $run['periods'] > 0
        ? 'Se generaron ' . $run['periods'] . ' periodo(s), ' . $run['invoices'] . ' factura(s) y ' . $run['tasks'] . ' tarea(s).'
        : 'No hay periodos pendientes de generar.';
    if ($run['errors'] !== []) {
        appJson(['success' => false, 'error' => $message . ' Errores: ' . implode(' ', $run['errors'])], 422);
    }
    appJson(['success' => true, 'message' => $message]);
}

if ($action === 'delete') {
    $service->delete($agencyId, $retainerId);
    appJson(['success' => true, 'message' => 'Contrato eliminado. Las facturas ya emitidas se conservan.']);
}

appJson(['error' => 'Acción no válida'], 400);
