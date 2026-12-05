<?php
// api/tickets.php - Gestión asíncrona de tickets de soporte
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__ . '/../config/app.php';

if (!isLoggedIn()) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'No autorizado']);
    exit;
}

$user = currentUser();
$db = getDB();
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

$stmtWebhookAgency = $db->prepare("SELECT agency_id FROM projects WHERE id = ?");
$stmtWebhookAgency->execute([$projectId]);
$webhookAgencyId = (int)$stmtWebhookAgency->fetchColumn();

$fetchTicket = static function (int $ticketId) use ($db): ?array {
    $stmt = $db->prepare("
        SELECT t.*, u.name AS author_name
        FROM tickets t
        LEFT JOIN users u ON u.id = t.user_id
        WHERE t.id = ?
    ");
    $stmt->execute([$ticketId]);
    return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
};

/** Contenido del editor ('html') o texto plano; si no es válido responde con el error y termina. */
$normalizeContent = static function (string $content, string $format): array {
    try {
        return \App\Support\CommentContent::fromInput($content, $format === 'html' ? 'html' : 'text');
    } catch (\DomainException $e) {
        http_response_code(422);
        echo json_encode(['success' => false, 'message' => $e->getMessage()]);
        exit;
    }
};

/**
 * Avisa a las personas mencionadas con el editor (@persona) que tienen acceso al proyecto.
 * Al editar se pasan los ids que ya estaban mencionados: solo se avisa a los nuevos.
 *
 * @param list<int> $alreadyMentioned
 */
$notifyTicketMentions = static function (string $content, string $format, int $ticketId, string $ticketTitle, array $alreadyMentioned = []) use ($projectId, $user): void {
    $mentionedIds = array_values(array_diff(\App\Support\CommentContent::mentionedUserIds($content, $format), $alreadyMentioned));
    if ($mentionedIds === []) {
        return;
    }
    $projectName = projectRepository()->name($projectId) ?? 'un proyecto';
    foreach (projectRepository()->mentionableUsers($projectId) as $mentioned) {
        if ((int)$mentioned['id'] === (int)$user['id'] || !in_array((int)$mentioned['id'], $mentionedIds, true)) {
            continue;
        }
        notificationService()->notifyTicketMention((int)$mentioned['id'], (int)$mentioned['agency_id'], (string)$user['name'], $projectName, $projectId, $ticketId, $ticketTitle);
    }
};

$dispatchWebhook = static function (string $event, array $ticket, array $previous = []) use ($webhookAgencyId): void {
    if ($webhookAgencyId > 0) {
        webhookService()->dispatch($webhookAgencyId, $event, $ticket, null, $previous);
    }
};

switch ($action) {
    case 'create':
        if (!canCreateProjectTickets($projectId, (int)$user['id'], $user['role'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Tu agencia no participa en este proyecto']);
            exit;
        }
        $title = trim($_POST['title'] ?? '');
        $normalized = $normalizeContent((string)($_POST['description'] ?? ''), (string)($_POST['format'] ?? 'text'));
        $description = $normalized['content'];
        $priority = in_array($_POST['priority'] ?? '', ['baja', 'media', 'alta', 'critica']) ? $_POST['priority'] : 'media';

        if (empty($title) || empty($description)) {
            echo json_encode(['success' => false, 'message' => 'Asunto y descripción son obligatorios']);
            exit;
        }

        $stmt = $db->prepare("INSERT INTO tickets (project_id, user_id, title, description, description_format, priority, status) VALUES (?, ?, ?, ?, ?, ?, 'abierto')");
        $stmt->execute([$projectId, $user['id'], $title, $description, $normalized['format'], $priority]);
        $ticketId = (int)$db->lastInsertId();
        $notifyTicketMentions($description, $normalized['format'], $ticketId, $title);

        $createdTicket = $fetchTicket($ticketId);
        if ($createdTicket !== null) {
            $dispatchWebhook('ticket.created', $createdTicket);
        }

        echo json_encode([
            'success' => true,
            'message' => 'Ticket registrado',
            'ticket' => [
                'id' => $ticketId,
                'title' => e($title),
                'description' => \App\Support\CommentContent::render($description, $normalized['format']),
                'priority' => $priority,
                'status' => 'abierto',
                'author_name' => e($user['name']),
                'created_at' => formatDate(date('Y-m-d H:i:s'), true)
            ]
        ]);
        break;

    case 'update_title':
        $ticketId = (int)($_POST['ticket_id'] ?? 0);
        $title = trim((string)($_POST['title'] ?? ''));

        $beforeTicket = $fetchTicket($ticketId);
        if ($beforeTicket === null || (int)$beforeTicket['project_id'] !== $projectId) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Ticket no encontrado']);
            exit;
        }

        // Mismo criterio que la descripción: el autor del ticket o quien puede eliminar tickets
        if ((int)$beforeTicket['user_id'] !== (int)$user['id']
            && !canDeleteProjectTickets($projectId, (int)$user['id'], $user['role'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'No tienes permiso para editar este ticket']);
            exit;
        }

        if ($title === '' || mb_strlen($title) > 200) {
            http_response_code(422);
            echo json_encode(['success' => false, 'message' => 'El asunto es obligatorio y no puede superar 200 caracteres']);
            exit;
        }

        if ($title !== (string)$beforeTicket['title']) {
            $db->prepare("UPDATE tickets SET title = ? WHERE id = ? AND project_id = ?")
                ->execute([$title, $ticketId, $projectId]);
            $afterTicket = $fetchTicket($ticketId);
            if ($afterTicket !== null) {
                $dispatchWebhook('ticket.updated', $afterTicket, ['title' => (string)$beforeTicket['title']]);
            }
        }

        echo json_encode([
            'success' => true,
            'message' => 'Asunto actualizado',
            'ticket_id' => $ticketId,
            'title' => e($title),
        ]);
        break;

    case 'update_description':
        $ticketId = (int)($_POST['ticket_id'] ?? 0);
        $normalized = $normalizeContent((string)($_POST['description'] ?? ''), (string)($_POST['format'] ?? 'text'));

        $beforeTicket = $fetchTicket($ticketId);
        if ($beforeTicket === null || (int)$beforeTicket['project_id'] !== $projectId) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Ticket no encontrado']);
            exit;
        }

        // El autor del ticket o quien puede eliminar tickets (administración / project managers)
        if ((int)$beforeTicket['user_id'] !== (int)$user['id']
            && !canDeleteProjectTickets($projectId, (int)$user['id'], $user['role'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'No tienes permiso para editar este ticket']);
            exit;
        }

        if ($normalized['content'] === '') {
            echo json_encode(['success' => false, 'message' => 'La descripción es obligatoria']);
            exit;
        }

        $db->prepare("UPDATE tickets SET description = ?, description_format = ?, description_edited_at = NOW() WHERE id = ? AND project_id = ?")
            ->execute([$normalized['content'], $normalized['format'], $ticketId, $projectId]);
        $notifyTicketMentions(
            $normalized['content'],
            $normalized['format'],
            $ticketId,
            (string)$beforeTicket['title'],
            \App\Support\CommentContent::mentionedUserIds((string)$beforeTicket['description'], (string)($beforeTicket['description_format'] ?? 'text'))
        );

        $afterTicket = $fetchTicket($ticketId);
        if ($afterTicket !== null) {
            $dispatchWebhook('ticket.updated', $afterTicket);
        }

        echo json_encode([
            'success' => true,
            'message' => 'Descripción actualizada',
            'ticket_id' => $ticketId,
            'description' => \App\Support\CommentContent::render($normalized['content'], $normalized['format']),
        ]);
        break;

    case 'update_status':
        if (!canChangeProjectTicketStatus($projectId, (int)$user['id'], $user['role'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Tu nivel de acceso no permite cambiar el estado de tickets']);
            exit;
        }

        $ticketId = (int)($_POST['ticket_id'] ?? 0);
        $status = (string)($_POST['status'] ?? '');
        if (!in_array($status, ['abierto', 'en_revision', 'resuelto', 'cerrado'], true)) {
            http_response_code(422);
            echo json_encode(['success' => false, 'message' => 'Estado de ticket no válido']);
            exit;
        }

        $beforeTicket = $fetchTicket($ticketId);
        if ($beforeTicket === null || (int)$beforeTicket['project_id'] !== $projectId) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Ticket no encontrado']);
            exit;
        }

        $stmt = $db->prepare("UPDATE tickets SET status = ? WHERE id = ? AND project_id = ?");
        $stmt->execute([$status, $ticketId, $projectId]);

        $afterTicket = $fetchTicket($ticketId);
        if ($afterTicket !== null) {
            $dispatchWebhook('ticket.updated', $afterTicket);
            if ((string)$beforeTicket['status'] !== (string)$afterTicket['status']) {
                $dispatchWebhook('ticket.status_changed', $afterTicket, ['status' => (string)$beforeTicket['status']]);
            }
        }

        echo json_encode([
            'success' => true,
            'message' => 'Estado del ticket actualizado',
            'ticket_id' => $ticketId,
            'status' => $status
        ]);
        break;

    case 'delete':
        if (!canDeleteProjectTickets($projectId, (int)$user['id'], $user['role'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Solo los Administradores y Project Managers pueden eliminar tickets']);
            exit;
        }

        $ticketId = (int)($_POST['ticket_id'] ?? 0);
        $deletedTicket = $fetchTicket($ticketId);
        if ($deletedTicket === null || (int)$deletedTicket['project_id'] !== $projectId) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Ticket no encontrado']);
            exit;
        }
        $stmt = $db->prepare("DELETE FROM tickets WHERE id = ? AND project_id = ?");
        $stmt->execute([$ticketId, $projectId]);

        $dispatchWebhook('ticket.deleted', $deletedTicket);

        echo json_encode([
            'success' => true,
            'message' => 'Ticket eliminado',
            'ticket_id' => $ticketId
        ]);
        break;

    case 'list_replies':
        $ticketId = (int)($_GET['ticket_id'] ?? ($_POST['ticket_id'] ?? 0));

        // Verificar que el ticket pertenezca al proyecto
        $stmtT = $db->prepare("SELECT id FROM tickets WHERE id = ? AND project_id = ?");
        $stmtT->execute([$ticketId, $projectId]);
        if (!$stmtT->fetch()) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Ticket no encontrado']);
            exit;
        }

        $stmtR = $db->prepare("
            SELECT r.*, u.name as author_name, u.role as author_role 
            FROM ticket_replies r 
            INNER JOIN users u ON r.user_id = u.id 
            WHERE r.ticket_id = ? 
            ORDER BY r.created_at ASC
        ");
        $stmtR->execute([$ticketId]);
        $replies = $stmtR->fetchAll();

        $data = array_map(function($r) use ($user) {
            $badge = getRoleBadge($r['author_role']);
            return [
                'id'          => (int)$r['id'],
                'ticket_id'   => (int)$r['ticket_id'],
                'user_id'     => (int)$r['user_id'],
                'author_name' => e($r['author_name']),
                'role_label'  => $badge['label'],
                'role_class'  => $badge['class'],
                'initials'    => strtoupper(substr($r['author_name'], 0, 2)),
                'message'     => \App\Support\CommentContent::render((string)$r['message'], (string)($r['message_format'] ?? 'text')),
                'raw_message' => $r['message'],
                'format'      => (string)($r['message_format'] ?? 'text'),
                'created_at'  => formatDate($r['created_at'], true),
                'edited_at'   => !empty($r['edited_at']) ? formatDate($r['edited_at'], true) : null,
                'can_delete'  => ($r['user_id'] == $user['id'] || (isProjectOwnerAgency($projectId, (int)$user['id']) && isAdmin()))
            ];
        }, $replies);

        echo json_encode(['success' => true, 'replies' => $data]);
        break;

    case 'add_reply':
        if (!canCreateProjectTickets($projectId, (int)$user['id'], $user['role'])) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Tu agencia no participa en este proyecto']);
            exit;
        }
        $ticketId = (int)($_POST['ticket_id'] ?? 0);
        $normalized = $normalizeContent((string)($_POST['message'] ?? ''), (string)($_POST['format'] ?? 'text'));
        $message = $normalized['content'];

        if ($ticketId <= 0) {
            echo json_encode(['success' => false, 'message' => 'Ticket no válido']);
            exit;
        }

        if (empty($message)) {
            echo json_encode(['success' => false, 'message' => 'El mensaje de respuesta no puede estar vacío']);
            exit;
        }

        // Verificar que el ticket exista en el proyecto
        $stmtT = $db->prepare("SELECT id, status, title FROM tickets WHERE id = ? AND project_id = ?");
        $stmtT->execute([$ticketId, $projectId]);
        $ticket = $stmtT->fetch();
        if (!$ticket) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Ticket no encontrado']);
            exit;
        }

        $stmtIns = $db->prepare("INSERT INTO ticket_replies (ticket_id, user_id, message, message_format) VALUES (?, ?, ?, ?)");
        $stmtIns->execute([$ticketId, $user['id'], $message, $normalized['format']]);
        $replyId = (int)$db->lastInsertId();
        $notifyTicketMentions($message, $normalized['format'], $ticketId, (string)$ticket['title']);

        // Actualizar updated_at en tickets
        $db->prepare("UPDATE tickets SET updated_at = NOW() WHERE id = ?")->execute([$ticketId]);

        $badge = getRoleBadge($user['role']);
        echo json_encode([
            'success' => true,
            'message' => 'Respuesta añadida al ticket',
            'reply' => [
                'id'          => $replyId,
                'ticket_id'   => $ticketId,
                'user_id'     => (int)$user['id'],
                'author_name' => e($user['name']),
                'role_label'  => $badge['label'],
                'role_class'  => $badge['class'],
                'initials'    => strtoupper(substr($user['name'], 0, 2)),
                'message'     => \App\Support\CommentContent::render($message, $normalized['format']),
                'raw_message' => $message,
                'format'      => $normalized['format'],
                'created_at'  => formatDate(date('Y-m-d H:i:s'), true),
                'can_delete'  => true
            ]
        ]);
        break;

    case 'update_reply':
        $replyId = (int)($_POST['reply_id'] ?? 0);
        $normalized = $normalizeContent((string)($_POST['message'] ?? ''), (string)($_POST['format'] ?? 'text'));

        $stmtChk = $db->prepare("SELECT r.id, r.user_id, r.ticket_id, r.message, r.message_format, t.title FROM ticket_replies r INNER JOIN tickets t ON r.ticket_id = t.id WHERE r.id = ? AND t.project_id = ?");
        $stmtChk->execute([$replyId, $projectId]);
        $rep = $stmtChk->fetch();

        if (!$rep) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Respuesta no encontrada']);
            exit;
        }

        // Mismo criterio que para eliminar: el autor o la administración de la agencia dueña
        if ($rep['user_id'] != $user['id']
            && !(isProjectOwnerAgency($projectId, (int)$user['id']) && isAdmin())) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'No tienes permiso para editar esta respuesta']);
            exit;
        }

        if ($normalized['content'] === '') {
            echo json_encode(['success' => false, 'message' => 'El mensaje de respuesta no puede estar vacío']);
            exit;
        }

        $db->prepare("UPDATE ticket_replies SET message = ?, message_format = ?, edited_at = NOW() WHERE id = ?")
            ->execute([$normalized['content'], $normalized['format'], $replyId]);
        $notifyTicketMentions(
            $normalized['content'],
            $normalized['format'],
            (int)$rep['ticket_id'],
            (string)$rep['title'],
            \App\Support\CommentContent::mentionedUserIds((string)$rep['message'], (string)($rep['message_format'] ?? 'text'))
        );

        echo json_encode([
            'success' => true,
            'message' => 'Respuesta actualizada',
            'reply' => [
                'id'          => $replyId,
                'message'     => \App\Support\CommentContent::render($normalized['content'], $normalized['format']),
                'raw_message' => $normalized['content'],
                'format'      => $normalized['format'],
                'edited_at'   => formatDate(date('Y-m-d H:i:s'), true),
            ]
        ]);
        break;

    case 'delete_reply':
        $replyId = (int)($_POST['reply_id'] ?? 0);
        $stmtChk = $db->prepare("SELECT r.id, r.user_id, r.ticket_id FROM ticket_replies r INNER JOIN tickets t ON r.ticket_id = t.id WHERE r.id = ? AND t.project_id = ?");
        $stmtChk->execute([$replyId, $projectId]);
        $rep = $stmtChk->fetch();

        if (!$rep) {
            http_response_code(404);
            echo json_encode(['success' => false, 'message' => 'Respuesta no encontrada']);
            exit;
        }

        if ($rep['user_id'] != $user['id']
            && !(isProjectOwnerAgency($projectId, (int)$user['id']) && isAdmin())) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'No tienes permiso para eliminar esta respuesta']);
            exit;
        }

        $stmtDel = $db->prepare("DELETE FROM ticket_replies WHERE id = ?");
        $stmtDel->execute([$replyId]);

        echo json_encode(['success' => true, 'message' => 'Respuesta eliminada']);
        break;

    default:
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Acción no válida']);
        break;
}
exit;
