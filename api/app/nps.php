<?php
// api/app/nps.php - Encuestas de satisfacción (NPS). Admin y PM con el módulo "nps".
// GET                                              → resumen, evolución mensual, encuestas y ajustes
// POST action=send, emails (coma/salto), [project_id], [name] → envío manual
// POST action=settings, auto_on_complete, question
// POST action=delete, survey_id
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;

if (!in_array($role, [Permissions::ADMIN, Permissions::PROJECT_MANAGER], true) || !moduleAllowed('nps')) {
    appJson(['error' => 'No tienes acceso a las encuestas de satisfacción.'], 403);
}

$service = npsService();

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    $stmt = getDB()->prepare('SELECT id, name FROM projects WHERE agency_id = ? AND archived_at IS NULL ORDER BY name');
    $stmt->execute([$agencyId]);
    appJson($service->dashboard($agencyId) + [
        'projects' => array_map(static fn(array $row): array => ['id' => (int)$row['id'], 'name' => $row['name']], $stmt->fetchAll(PDO::FETCH_ASSOC)),
    ]);
}

$action = (string)($_POST['action'] ?? '');
switch ($action) {
    case 'send':
        $emails = preg_split('/[\s,;]+/', (string)($_POST['emails'] ?? '')) ?: [];
        $projectId = (int)($_POST['project_id'] ?? 0);
        $result = $service->sendManual($agencyId, $userId, $emails, $projectId > 0 ? $projectId : null, (string)($_POST['name'] ?? ''));
        $message = $result['sent'] . ' encuesta(s) enviada(s).';
        if ($result['skipped'] > 0) {
            $message .= ' ' . $result['skipped'] . ' omitida(s): ya recibieron una en los últimos ' . \App\Service\NpsService::COOLDOWN_DAYS . ' días.';
        }
        appJson(['success' => true] + $result + ['message' => $message]);
    case 'settings':
        if ($role !== Permissions::ADMIN) {
            appJson(['error' => 'Solo un administrador puede cambiar los ajustes.'], 403);
        }
        $service->saveSettings($agencyId, filter_var($_POST['auto_on_complete'] ?? false, FILTER_VALIDATE_BOOLEAN), (string)($_POST['question'] ?? ''));
        appJson(['success' => true, 'message' => 'Ajustes guardados.']);
    case 'delete':
        $service->delete($agencyId, (int)($_POST['survey_id'] ?? 0));
        appJson(['success' => true, 'message' => 'Encuesta eliminada.']);
}

appJson(['error' => 'Acción no válida.'], 400);
