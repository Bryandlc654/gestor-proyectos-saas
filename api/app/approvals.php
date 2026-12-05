<?php
// api/app/approvals.php - Aprobaciones de entregables por el cliente.
// GET  ?project_id=N                          → solicitudes con versiones e historial
// GET  ?action=download|view&version_id=N      → archivo de una versión
// POST action=create (multipart)               → nueva solicitud con su versión 1        [equipo]
// POST action=version (multipart), request_id  → nueva versión, vuelve a "pendiente"     [equipo]
// POST action=decide, request_id, version, decision=approved|changes_requested, comment
//        - el cliente decide por sí mismo; un admin/PM puede registrarla en nombre del cliente
// POST action=comment | cancel | delete
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Upload\AttachmentStorage;

$db = getDB();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uploadDir = dirname(__DIR__, 2) . '/uploads/';
$service = approvalService();

if ($method === 'GET' && in_array($_GET['action'] ?? '', ['download', 'view'], true)) {
    $version = $service->versionFile((int)($_GET['version_id'] ?? 0));
    if ($version === null || empty($version['stored_name']) || !canAccessProject((int)$version['project_id'], $userId, $role)) {
        appJson(['error' => 'Archivo no encontrado'], 404);
    }
    $path = $uploadDir . basename((string)$version['stored_name']);
    if (!is_file($path)) {
        appJson(['error' => 'El archivo no existe en el servidor'], 404);
    }
    if ($_GET['action'] === 'view') {
        $contentType = AttachmentStorage::previewContentType($version['file_type']);
        if ($contentType === null) {
            appJson(['error' => 'Este tipo de archivo no admite vista previa'], 415);
        }
        AttachmentStorage::sendInline($path, (string)$version['original_name'], $contentType);
    }

    $downloadName = basename((string)$version['original_name']);
    $asciiName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $downloadName);
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    header_remove('Content-Encoding');
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . $asciiName . '"; filename*=UTF-8\'\'' . rawurlencode($downloadName));
    header('Cache-Control: private, must-revalidate');
    header('Content-Length: ' . filesize($path));
    readfile($path);
    exit;
}

$projectId = (int)($method === 'GET' ? ($_GET['project_id'] ?? 0) : ($_POST['project_id'] ?? 0));
if ($projectId <= 0 || !canAccessProject($projectId, $userId, $role)) {
    appJson(['error' => 'Sin acceso al proyecto'], 403);
}

$stmt = $db->prepare('SELECT agency_id, name FROM projects WHERE id = ?');
$stmt->execute([$projectId]);
$project = $stmt->fetch(PDO::FETCH_ASSOC);
$projectAgencyId = (int)$project['agency_id'];

$isClient = $role === Permissions::CLIENTE;
$canPublish = !$isClient && canManageProjectStructure($projectId, $userId, $role);
$canDecideOnBehalf = !$isClient && canManageProject($projectId, $userId, $role);
$userName = (string)($user['name'] ?? 'Usuario');

if ($method === 'GET') {
    appJson([
        'requests' => $service->listForProject($projectId, $isClient),
        'canPublish' => $canPublish,
        'canDecide' => $isClient,
        'canDecideOnBehalf' => $canDecideOnBehalf,
        'isClient' => $isClient,
    ]);
}

appMethod('POST');

if (requestExceededPostLimit()) {
    appJson(['error' => 'El archivo es demasiado grande para el servidor.'], 413);
}

$action = (string)($_POST['action'] ?? '');
$requestId = (int)($_POST['request_id'] ?? 0);

/** Guarda el archivo subido (si lo hay) y devuelve sus datos; corta con 422 si no es válido. */
function approvalUpload(): ?array
{
    $file = $_FILES['file'] ?? null;
    if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    $upload = storeUploadedAttachment($file);
    if (!$upload['ok']) {
        appJson(['error' => $upload['error']], 422);
    }

    return $upload;
}

/** Si la operación falla después de subir el archivo, no lo deja huérfano en el disco. */
function discardUpload(?array $upload, string $uploadDir): void
{
    if ($upload !== null && !empty($upload['stored_name'])) {
        @unlink($uploadDir . basename((string)$upload['stored_name']));
    }
}

if ($action === 'create' || $action === 'version') {
    if (!$canPublish) {
        appJson(['error' => 'Tu acceso a este proyecto no permite publicar entregables.'], 403);
    }
    $upload = approvalUpload();
    try {
        if ($action === 'create') {
            $id = $service->create($projectAgencyId, $projectId, $userId, $userName, (string)$project['name'], $_POST, $upload);
            appJson(['success' => true, 'id' => $id, 'message' => 'Entregable enviado al cliente para su aprobación.']);
        }
        $version = $service->addVersion($projectAgencyId, $projectId, $requestId, $userId, $userName, (string)$project['name'], (string)($_POST['note'] ?? ''), (string)($_POST['link_url'] ?? ''), $upload);
        appJson(['success' => true, 'version' => $version, 'message' => 'Versión ' . $version . ' enviada al cliente.']);
    } catch (Throwable $e) {
        discardUpload($upload, $uploadDir);
        throw $e;
    }
}

if ($action === 'decide') {
    $onBehalf = !$isClient;
    if ($onBehalf && !$canDecideOnBehalf) {
        appJson(['error' => 'Solo el cliente, o un administrador/PM en su nombre, puede aprobar.'], 403);
    }
    $decision = (string)($_POST['decision'] ?? '');
    $service->decide($projectAgencyId, $projectId, $requestId, (int)($_POST['version'] ?? 0), $decision, (string)($_POST['comment'] ?? ''), $userId, $userName, $onBehalf);
    appJson(['success' => true, 'message' => $decision === 'approved' ? 'Entregable aprobado.' : 'Se enviaron los cambios solicitados al equipo.']);
}

if ($action === 'comment') {
    $service->comment($projectId, $requestId, (string)($_POST['comment'] ?? ''), $userId, $userName);
    appJson(['success' => true, 'message' => 'Comentario añadido.']);
}

if ($action === 'cancel' || $action === 'delete') {
    if (!$canPublish) {
        appJson(['error' => 'Tu acceso a este proyecto no permite gestionar aprobaciones.'], 403);
    }
    if ($action === 'cancel') {
        $service->cancel($projectId, $requestId, $userId, $userName);
        appJson(['success' => true, 'message' => 'Solicitud cancelada.']);
    }
    foreach ($service->delete($projectId, $requestId, $userId) as $storedName) {
        @unlink($uploadDir . basename($storedName));
    }
    appJson(['success' => true, 'message' => 'Solicitud eliminada.']);
}

appJson(['error' => 'Acción no válida'], 400);
