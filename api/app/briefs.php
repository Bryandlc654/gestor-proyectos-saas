<?php
// api/app/briefs.php - Formularios de brief (gestión del equipo). Admin y PM con el módulo "briefs".
// GET [form_id] [status=open|new|reviewed|converted|archived|all] → formularios, respuestas y catálogos
// POST action=save [form_id], title, intro, fields (JSON), success_message, create_deal, owner_id, is_active
// POST action=regenerate, form_id          → nuevo enlace público (el anterior deja de funcionar)
// POST action=delete, form_id
// POST action=submission_status, submission_id, status (new|reviewed|archived)
// POST action=convert, submission_id       → crea empresa/contacto/negocio en el CRM
// POST action=delete_submission, submission_id
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Service\BriefService;

if (!in_array($role, [Permissions::ADMIN, Permissions::PROJECT_MANAGER], true) || !moduleAllowed('briefs')) {
    appJson(['error' => 'No tienes acceso a los formularios de brief.'], 403);
}

$service = briefService();

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
    $formId = (int)($_GET['form_id'] ?? 0);
    $stmt = getDB()->prepare("SELECT id, name FROM users WHERE agency_id = ? AND role <> 'cliente' ORDER BY name");
    $stmt->execute([$agencyId]);
    appJson([
        'forms' => $service->forms($agencyId),
        'submissions' => $service->submissions($agencyId, $formId > 0 ? $formId : null, (string)($_GET['status'] ?? 'open')),
        'users' => array_map(static fn(array $row): array => ['id' => (int)$row['id'], 'name' => $row['name']], $stmt->fetchAll(PDO::FETCH_ASSOC)),
        'fieldTypes' => BriefService::FIELD_TYPES,
        'defaultFields' => BriefService::defaultFields(),
        'baseUrl' => rtrim(appUrl(), '/'),
    ]);
}

$action = (string)($_POST['action'] ?? '');
$formId = (int)($_POST['form_id'] ?? 0);
$submissionId = (int)($_POST['submission_id'] ?? 0);

switch ($action) {
    case 'save':
        $id = $service->saveForm($agencyId, $userId, $formId > 0 ? $formId : null, $_POST);
        activityRepository()->logByUser($userId, null, $formId > 0 ? 'brief.updated' : 'brief.created', ($formId > 0 ? 'Actualizó' : 'Creó') . ' el formulario de brief "' . trim((string)$_POST['title']) . '"');
        appJson(['success' => true, 'id' => $id, 'message' => 'Formulario guardado.']);
    case 'regenerate':
        $service->regenerateToken($agencyId, $formId);
        appJson(['success' => true, 'message' => 'Se generó un enlace nuevo. El anterior ya no funciona.']);
    case 'delete':
        $service->deleteForm($agencyId, $formId);
        appJson(['success' => true, 'message' => 'Formulario eliminado junto con sus respuestas.']);
    case 'submission_status':
        $service->setSubmissionStatus($agencyId, $submissionId, (string)($_POST['status'] ?? ''));
        appJson(['success' => true]);
    case 'convert':
        $dealId = $service->convertToDeal($agencyId, $submissionId, $userId);
        appJson(['success' => true, 'deal_id' => $dealId, 'message' => 'Negocio creado en el CRM.']);
    case 'delete_submission':
        $service->deleteSubmission($agencyId, $submissionId);
        appJson(['success' => true, 'message' => 'Respuesta eliminada.']);
}

appJson(['error' => 'Acción no válida.'], 400);
