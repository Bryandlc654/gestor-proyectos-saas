<?php
// api/files.php - Descarga, subida y eliminación de archivos adjuntos
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__ . '/../config/app.php';

if (!isLoggedIn()) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'No autorizado']);
    exit;
}

$user = currentUser();
$db = getDB();

// Descarga (download) o vista previa (view) vía GET: protegidas por sesión y permisos, sin token en la URL
if (in_array($_GET['action'] ?? '', ['download', 'view'], true)) {
    header('Content-Type: text/plain; charset=utf-8');
    $fileId = (int)($_GET['id'] ?? 0);

    $stmt = $db->prepare("SELECT * FROM project_files WHERE id = ?");
    $stmt->execute([$fileId]);
    $file = $stmt->fetch();

    // Un cliente solo puede descargar sus propios adjuntos y los que el equipo compartió con él.
    // Los documentos de factura solo los descarga quien gestiona las finanzas del proyecto.
    $isInvoiceDocument = $file !== false && !empty($file['invoice_id']);
    $allowed = $file !== false && ($isInvoiceDocument
        ? canManageProject((int)$file['project_id'], (int)$user['id'], $user['role'])
        : canAccessProject($file['project_id'], $user['id'], $user['role']));

    if (!$allowed
        || ($user['role'] === 'cliente' && $file['user_id'] != $user['id'] && (int)($file['client_visible'] ?? 0) !== 1)) {
        http_response_code(404);
        exit('Archivo no encontrado o acceso denegado.');
    }

    $filePath = __DIR__ . '/../uploads/' . $file['stored_name'];
    if (!is_file($filePath)) {
        http_response_code(404);
        exit('El archivo no existe en el servidor.');
    }

    if ($_GET['action'] === 'view') {
        $contentType = \App\Upload\AttachmentStorage::previewContentType($file['file_type'] ?? null);
        if ($contentType === null) {
            http_response_code(415);
            exit('Este tipo de archivo no admite vista previa.');
        }
        \App\Upload\AttachmentStorage::sendInline($filePath, (string)$file['original_name'], $contentType);
    }

    // Nombre de descarga saneado (evita inyección de cabeceras) + versión UTF-8 (RFC 5987)
    $downloadName = basename($file['original_name']);
    $asciiName = preg_replace('/[^A-Za-z0-9._ -]/', '_', $downloadName);

    // Desactivar la compresión gzip global: el cuerpo debe coincidir con Content-Length
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    header_remove('Content-Encoding');

    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . $asciiName . '"; filename*=UTF-8\'\'' . rawurlencode($downloadName));
    header('Cache-Control: private, must-revalidate');
    header('Content-Length: ' . filesize($filePath));
    readfile($filePath);
    exit;
}
if (requestExceededPostLimit()) {
    http_response_code(413);
    echo json_encode(['success' => false, 'message' => 'El archivo es demasiado grande para el servidor.']);
    exit;
}

$csrf = $_POST['csrf_token'] ?? '';
$action = $_POST['action'] ?? '';
$projectId = (int)($_POST['project_id'] ?? 0);

if (!verify_csrf($csrf)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'message' => 'Token de seguridad inválido']);
    exit;
}

// Verificar pertenencia o acceso al proyecto según rol
if (!canAccessProject($projectId, $user['id'], $user['role'])) {
    http_response_code(403);
    echo json_encode(['success' => false, 'message' => 'Acceso denegado al proyecto']);
    exit;
}

// Subir archivos: equipo dueño y agencias invitadas con acceso de colaboración.
// Gestionar (borrar) archivos de otros: solo el equipo interno de la agencia dueña.
$canUploadFiles = canUploadProjectFiles($projectId, (int)$user['id'], $user['role']);
$canManageAllFiles = canManageProjectStructure($projectId, (int)$user['id'], $user['role']);

switch ($action) {
    case 'upload':
        if (!$canUploadFiles) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Tu acceso a este proyecto es de solo lectura']);
            exit;
        }
        $folderId = !empty($_POST['folder_id']) ? (int)$_POST['folder_id'] : null;
        $taskId = !empty($_POST['task_id']) ? (int)$_POST['task_id'] : null;
        if ($user['role'] === 'cliente') {
            $taskId = null;
        }

        if (($folderId && !folderBelongsToProject($folderId, $projectId)) || ($taskId && !taskBelongsToProject($taskId, $projectId))) {
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'La carpeta o tarea no pertenece a este proyecto']);
            exit;
        }

        $upload = storeUploadedAttachment($_FILES['attachment'] ?? []);
        if (!$upload['ok']) {
            echo json_encode(['success' => false, 'message' => $upload['error']]);
            exit;
        }

        $stmt = $db->prepare("INSERT INTO project_files (project_id, user_id, folder_id, task_id, original_name, stored_name, file_size, file_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([
            $projectId,
            $user['id'],
            $folderId,
            $taskId,
            $upload['original_name'],
            $upload['stored_name'],
            $upload['size'],
            $upload['mime']
        ]);
        $fileId = (int)$db->lastInsertId();

        $taskTitle = null;
        if ($taskId) {
            $stT = $db->prepare("SELECT title FROM tasks WHERE id = ?");
            $stT->execute([$taskId]);
            $taskTitle = $stT->fetchColumn();
        }

        echo json_encode([
            'success' => true,
            'message' => 'Archivo subido con éxito',
            'file' => [
                'id' => $fileId,
                'folder_id' => $folderId,
                'task_id' => $taskId,
                'task_title' => $taskTitle ? e($taskTitle) : null,
                'original_name' => e($upload['original_name']),
                'file_size' => formatBytes($upload['size']),
                'created_at' => formatDate(date('Y-m-d')),
                'download_url' => "api/files.php?action=download&id={$fileId}"
            ]
        ]);
        break;

    // Compartir (o dejar de compartir) un archivo con el cliente: solo el equipo interno de la agencia dueña.
    case 'set_client_visible':
        $fileId = (int)($_POST['file_id'] ?? 0);
        if (!$canManageAllFiles) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'No puedes compartir archivos de este proyecto']);
            exit;
        }
        $visible = ($_POST['visible'] ?? '') === '1' ? 1 : 0;
        $stmt = $db->prepare("SELECT original_name FROM project_files WHERE id = ? AND project_id = ? AND invoice_id IS NULL");
        $stmt->execute([$fileId, $projectId]);
        $name = $stmt->fetchColumn();
        if ($name === false) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Archivo no encontrado']);
            exit;
        }
        $db->prepare("UPDATE project_files SET client_visible = ? WHERE id = ?")->execute([$visible, $fileId]);
        activityRepository()->logByUser((int)$user['id'], $projectId, 'file.client_visibility', ($visible ? 'Compartió con el cliente el archivo "' : 'Dejó de compartir con el cliente el archivo "') . $name . '"');
        echo json_encode(['success' => true, 'file_id' => $fileId, 'client_visible' => $visible === 1, 'message' => $visible ? 'El cliente ya puede ver y descargar el archivo.' : 'El archivo ya no está compartido con el cliente.']);
        break;

    case 'delete':
        $fileId = (int)($_POST['file_id'] ?? 0);
        $stmt = $db->prepare("SELECT id, user_id, stored_name FROM project_files WHERE id = ? AND project_id = ?");
        $stmt->execute([$fileId, $projectId]);
        $f = $stmt->fetch();

        if (!$f) {
            echo json_encode(['success' => false, 'message' => 'Archivo no encontrado']);
            exit;
        }

        // Fuera del equipo interno dueño, cada agencia solo puede borrar sus propios archivos.
        $isOwnFile = $f['user_id'] == $user['id'];
        if (!$isOwnFile && !$canManageAllFiles) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Solo puedes eliminar tus propios adjuntos']);
            exit;
        }
        if (!$canUploadFiles && !$canManageAllFiles) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Tu acceso a este proyecto es de solo lectura']);
            exit;
        }

        $filePath = __DIR__ . '/../uploads/' . $f['stored_name'];
        if (file_exists($filePath)) {
            @unlink($filePath);
        }
        $del = $db->prepare("DELETE FROM project_files WHERE id = ?");
        $del->execute([$fileId]);

        echo json_encode([
            'success' => true,
            'message' => 'Archivo eliminado',
            'file_id' => $fileId
        ]);
        break;

    default:
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Acción no válida']);
        break;
}
exit;
