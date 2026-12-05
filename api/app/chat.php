<?php
// api/app/chat.php - Chat del equipo (canales públicos, privados, de proyecto y mensajes directos).
//
// GET  ?action=bootstrap                         → canales con no leídos, equipo (para directos/privados)
// GET  ?action=unread                            → total de no leídos (menú lateral)
// GET  ?action=messages&channel=ID[&before=ID|&after=ID] → canal + mensajes (50 por página)
// GET  ?action=members&channel=ID                → miembros (privados y directos)
// GET  ?action=projects                          → proyectos visibles (para abrir su canal)
// GET  ?action=token                             → permiso de conexión al servidor de tiempo real
// GET  ?action=file&id=ID[&download=1]            → adjunto (solo si se puede leer su canal)
// POST action=send (con files[] opcional) | edit_message | delete_message | mark_read | create_channel
//      | open_dm | open_project | join | leave | add_members | remove_member | update_channel | archive
//
// Los mensajes se guardan aquí (fuente de verdad); al servidor de tiempo real solo se le avisa con ids.
require_once __DIR__ . '/_bootstrap.php';

use App\Security\Permissions;
use App\Service\RealtimeService;
use App\Support\CommentContent;
use App\Upload\AttachmentStorage;

const CHAT_MAX_MESSAGES_PER_MINUTE = 30;
const CHAT_MAX_FILES_PER_MESSAGE = 10;
const CHAT_UPLOAD_DIR = __DIR__ . '/../../uploads/chat/';

if ($role === Permissions::CLIENTE || !moduleAllowed('chat')) {
    appJson(['error' => 'No tienes acceso al chat.'], 403);
}

$chat = chatRepository();
$realtime = realtimeService();
$visibleProjectIds = projectRepository()->visibleProjectIds($userId, $role);

/** Nivel de acceso por proyecto visible ('owner', 'collaborate', 'view'). @return array<int, string> */
function chatProjectLevels(): array
{
    static $levels = null;
    global $visibleProjectIds, $userId, $role;
    if ($levels === null) {
        $levels = [];
        foreach (projectRepository()->accessContexts($visibleProjectIds, $userId, $role) as $projectId => $context) {
            $levels[(int)$projectId] = (string)$context['level'];
        }
    }
    return $levels;
}

/** Canal con el acceso pedido ('read' o 'write'); si no, responde y termina. */
function chatChannelOrFail(int $channelId, string $need = 'read'): array
{
    global $chat, $userId, $role, $agencyId;
    $channel = $channelId > 0 ? $chat->find($channelId) : null;
    $access = $channel !== null ? $chat->access($channel, $userId, $role, $agencyId, chatProjectLevels()) : 'none';
    if ($access === 'none') {
        appJson(['error' => 'Canal no encontrado.'], 404);
    }
    if ($need === 'write' && $access !== 'write') {
        appJson(['error' => 'Solo puedes leer este canal.'], 403);
    }
    $channel['access'] = $access;
    return $channel;
}

/** Quien puede renombrar, archivar y gestionar miembros: el dueño del canal o la administración. */
function chatCanManage(array $channel): bool
{
    global $chat, $userId, $role;
    if (!in_array($channel['type'], ['public', 'private'], true)) {
        return false;
    }
    return $role === Permissions::ADMIN || $chat->isOwner((int)$channel['id'], $userId);
}

/**
 * Fecha de MySQL lista para el navegador, sin zona horaria: igual que el resto de la app, se lee
 * como hora local. (Convertirla con la zona de PHP la desfasaba cuando PHP y MySQL no coinciden.)
 */
function chatIso(?string $datetime): ?string
{
    return $datetime !== null && $datetime !== '' ? str_replace(' ', 'T', substr($datetime, 0, 19)) : null;
}

/** @param array<string, mixed> $row */
function chatPresentMessage(array $row, array $attachments = []): array
{
    return [
        'id' => (int)$row['id'],
        'userId' => $row['user_id'] !== null ? (int)$row['user_id'] : null,
        'userName' => $row['user_name'] !== null ? (string)$row['user_name'] : 'Usuario eliminado',
        'html' => CommentContent::render((string)$row['content'], (string)$row['content_format']),
        'createdAt' => chatIso($row['created_at']),
        'editedAt' => chatIso($row['edited_at']),
        'attachments' => array_map(static fn(array $file): array => [
            'id' => $file['id'],
            'name' => $file['name'],
            'size' => $file['size'],
            'mime' => $file['mime'],
            'isImage' => isset(AttachmentStorage::IMAGE_MIMES[$file['mime']]),
            'canPreview' => AttachmentStorage::previewContentType($file['mime']) !== null,
            'url' => '/api/app/chat.php?action=file&id=' . $file['id'],
        ], $attachments),
    ];
}

/** Mensaje recién guardado o editado, leído de la base de datos (con sus adjuntos). */
function chatMessagePayload(int $messageId): array
{
    global $chat;
    $row = $chat->findMessage($messageId);
    return chatPresentMessage($row ?? [], $chat->attachmentsFor([$messageId])[$messageId] ?? []);
}

/** Si esa persona puede leer el canal (para no notificar menciones a quien no lo ve). */
function chatUserCanRead(array $channel, int $targetId): bool
{
    global $chat;
    $stmt = getDB()->prepare('SELECT id, role, agency_id FROM users WHERE id = ?');
    $stmt->execute([$targetId]);
    $target = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($target === false || $target['role'] === Permissions::CLIENTE || !moduleAllowed('chat', (string)$target['role'], (int)$target['agency_id'])) {
        return false;
    }
    $levels = [];
    if ($channel['type'] === 'project') {
        $projectId = (int)$channel['project_id'];
        if (in_array($projectId, projectRepository()->visibleProjectIds($targetId, (string)$target['role']), true)) {
            foreach (projectRepository()->accessContexts([$projectId], $targetId, (string)$target['role']) as $id => $context) {
                $levels[(int)$id] = (string)$context['level'];
            }
        }
    }
    return $chat->access($channel, $targetId, (string)$target['role'], (int)$target['agency_id'], $levels) !== 'none';
}

/**
 * Notifica a las personas mencionadas con @ que pueden leer el canal (sin correo: el chat es inmediato).
 * @param int[] $alreadyMentioned menciones que ya tenía el mensaje (al editarlo solo se avisa a las nuevas)
 */
function chatNotifyMentions(array $channel, string $content, string $format, array $alreadyMentioned = []): void
{
    global $userId, $user;
    $targets = array_diff(CommentContent::mentionedUserIds($content, $format), $alreadyMentioned, [$userId]);
    if ($targets === []) {
        return;
    }
    $place = chatPresentChannel($channel);
    $where = match ($channel['type']) {
        'dm' => 'un mensaje directo',
        'project' => 'el canal del proyecto "' . $place['title'] . '"',
        default => '#' . $place['title'],
    };
    foreach (array_slice(array_values($targets), 0, 50) as $targetId) {
        if (!chatUserCanRead($channel, (int)$targetId)) {
            continue;
        }
        $stmt = getDB()->prepare('SELECT agency_id FROM users WHERE id = ?');
        $stmt->execute([(int)$targetId]);
        notificationService()->notifyChatMention((int)$targetId, (int)$stmt->fetchColumn(), (string)$user['name'], $where, (int)$channel['id']);
    }
}

/**
 * Archivos de files[] normalizados. @return list<array{name: string, type: string, tmp_name: string, error: int, size: int}>
 */
function chatUploadedFiles(): array
{
    $raw = $_FILES['files'] ?? null;
    if (!is_array($raw) || !isset($raw['name'])) {
        return [];
    }
    if (!is_array($raw['name'])) {
        return $raw['error'] === UPLOAD_ERR_NO_FILE ? [] : [$raw];
    }
    $files = [];
    foreach ($raw['name'] as $i => $name) {
        if ((int)$raw['error'][$i] === UPLOAD_ERR_NO_FILE) {
            continue;
        }
        $files[] = ['name' => (string)$name, 'type' => (string)$raw['type'][$i], 'tmp_name' => (string)$raw['tmp_name'][$i], 'error' => (int)$raw['error'][$i], 'size' => (int)$raw['size'][$i]];
    }
    return $files;
}

/** Datos del canal para la cabecera. */
function chatPresentChannel(array $channel): array
{
    global $chat, $userId;
    $members = in_array($channel['type'], ['private', 'dm'], true) ? $chat->members((int)$channel['id']) : [];
    $title = (string)($channel['name'] ?? '');
    $projectName = null;
    if ($channel['type'] === 'project') {
        $stmt = getDB()->prepare('SELECT name FROM projects WHERE id = ?');
        $stmt->execute([(int)$channel['project_id']]);
        $projectName = (string)($stmt->fetchColumn() ?: 'Proyecto');
        $title = $projectName;
    } elseif ($channel['type'] === 'dm') {
        foreach ($members as $member) {
            if ($member['id'] !== $userId) {
                $title = $member['name'];
            }
        }
    }
    return [
        'id' => (int)$channel['id'],
        'type' => (string)$channel['type'],
        'title' => $title !== '' ? $title : 'Canal',
        'description' => $channel['description'] !== null ? (string)$channel['description'] : null,
        'projectId' => $channel['project_id'] !== null ? (int)$channel['project_id'] : null,
        'access' => (string)$channel['access'],
        'isMember' => $chat->isMember((int)$channel['id'], $userId),
        'canManage' => chatCanManage($channel),
        'members' => $members,
    ];
}

/**
 * Avisa a esas personas de que su lista de canales cambió (canal nuevo, añadido o quitado).
 * Incluye siempre a quien hace el cambio: así todas sus pestañas renuevan el permiso de tiempo
 * real y reciben ya los mensajes del canal que acaba de crear o abrir.
 * @param int[] $userIds
 */
function chatNotifyChannelsChanged(array $userIds): void
{
    global $realtime, $userId;
    $targets = [];
    foreach (array_unique(array_map('intval', [...$userIds, $userId])) as $id) {
        if ($id > 0) {
            $targets[] = RealtimeService::userChannel($id);
        }
    }
    $realtime->publish($targets, 'channels.changed');
}

/** @return list<int> */
function chatIdList(mixed $raw): array
{
    $values = is_array($raw) ? $raw : explode(',', (string)$raw);
    return array_values(array_unique(array_filter(array_map(static fn($v): int => (int)trim((string)$v), $values), static fn(int $v): bool => $v > 0)));
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (requestExceededPostLimit()) {
    appJson(['error' => 'Los archivos superan el tamaño máximo que admite el servidor.'], 413);
}
$action = (string)($method === 'GET' ? ($_GET['action'] ?? 'bootstrap') : ($_POST['action'] ?? ''));

if ($method === 'GET') {
    switch ($action) {
        case 'bootstrap':
            appJson([
                'me' => ['id' => $userId, 'name' => (string)$user['name']],
                'channels' => $chat->channelsFor($userId, $agencyId, $visibleProjectIds),
                'staff' => $chat->staff($agencyId, $userId),
                'isAdmin' => $role === Permissions::ADMIN,
                'realtime' => $realtime->enabled(),
            ]);

        case 'unread':
            $total = 0;
            foreach ($chat->channelsFor($userId, $agencyId, $visibleProjectIds) as $channel) {
                if (!$channel['muted']) {
                    $total += $channel['unread'];
                }
            }
            appJson(['total' => $total]);

        case 'messages':
            $channel = chatChannelOrFail((int)($_GET['channel'] ?? 0));
            $before = isset($_GET['before']) ? max(1, (int)$_GET['before']) : null;
            $after = isset($_GET['after']) ? max(0, (int)$_GET['after']) : null;
            $rows = $chat->messages((int)$channel['id'], $before, $after);
            $attachments = $chat->attachmentsFor(array_column($rows, 'id'));
            appJson([
                'channel' => chatPresentChannel($channel),
                'messages' => array_map(static fn(array $row): array => chatPresentMessage($row, $attachments[(int)$row['id']] ?? []), $rows),
                'hasMore' => $after === null && count($rows) >= \App\Repository\ChatRepository::PAGE_SIZE,
            ]);

        case 'file':
            $file = $chat->findAttachment((int)($_GET['id'] ?? 0));
            if ($file === null || $file['message_deleted_at'] !== null) {
                appJson(['error' => 'Archivo no encontrado.'], 404);
            }
            chatChannelOrFail((int)$file['channel_id']);
            $path = CHAT_UPLOAD_DIR . basename((string)$file['stored_name']);
            if (!is_file($path)) {
                appJson(['error' => 'El archivo no existe en el servidor.'], 404);
            }
            $preview = AttachmentStorage::previewContentType((string)$file['mime']);
            if ($preview !== null && !isset($_GET['download'])) {
                AttachmentStorage::sendInline($path, (string)$file['original_name'], $preview);
            }
            $name = basename((string)$file['original_name']);
            while (ob_get_level() > 0) {
                ob_end_clean();
            }
            header_remove('Content-Encoding');
            header('Content-Type: application/octet-stream');
            header('X-Content-Type-Options: nosniff');
            header('Content-Disposition: attachment; filename="' . preg_replace('/[^A-Za-z0-9._ -]/', '_', $name) . '"; filename*=UTF-8\'\'' . rawurlencode($name));
            header('Cache-Control: private, must-revalidate');
            header('Content-Length: ' . filesize($path));
            readfile($path);
            exit;

        case 'members':
            $channel = chatChannelOrFail((int)($_GET['channel'] ?? 0));
            appJson(['members' => $chat->members((int)$channel['id'])]);

        case 'projects':
            $ids = $visibleProjectIds;
            if ($ids === []) {
                appJson(['projects' => []]);
            }
            $stmt = getDB()->prepare('SELECT id, name, color FROM projects WHERE id IN (' . implode(',', array_fill(0, count($ids), '?')) . ') ORDER BY name');
            $stmt->execute($ids);
            appJson(['projects' => array_map(static fn(array $p): array => ['id' => (int)$p['id'], 'name' => (string)$p['name'], 'color' => $p['color']], $stmt->fetchAll(PDO::FETCH_ASSOC))]);

        case 'token':
            if (!$realtime->enabled()) {
                appJson(['enabled' => false]);
            }
            $channels = [RealtimeService::userChannel($userId)];
            foreach ($chat->channelsFor($userId, $agencyId, $visibleProjectIds) as $channel) {
                $channels[] = RealtimeService::chatChannel($channel['id']);
            }
            appJson([
                'enabled' => true,
                'url' => $realtime->socketUrl(),
                'token' => $realtime->token($userId, $channels),
                'expiresIn' => RealtimeService::TOKEN_TTL,
            ]);
    }
    appJson(['error' => 'Acción no válida.'], 400);
}

switch ($action) {
    case 'send':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0), 'write');
        if ($chat->recentCount($userId) >= CHAT_MAX_MESSAGES_PER_MINUTE) {
            appJson(['error' => 'Estás enviando mensajes muy rápido. Espera unos segundos.'], 429);
        }
        $normalized = CommentContent::fromInput((string)($_POST['content'] ?? ''), (string)($_POST['format'] ?? 'html') === 'text' ? 'text' : 'html');
        $uploads = chatUploadedFiles();
        if ($normalized['content'] === '' && $uploads === []) {
            appJson(['error' => 'El mensaje está vacío.'], 422);
        }
        if (count($uploads) > CHAT_MAX_FILES_PER_MESSAGE) {
            appJson(['error' => 'Puedes adjuntar hasta ' . CHAT_MAX_FILES_PER_MESSAGE . ' archivos por mensaje.'], 422);
        }
        // Primero se guardan todos los archivos: si uno falla, no se publica nada
        $storage = new AttachmentStorage(CHAT_UPLOAD_DIR);
        $stored = [];
        foreach ($uploads as $upload) {
            $result = $storage->store($upload);
            if (!$result['ok']) {
                foreach ($stored as $done) {
                    @unlink(CHAT_UPLOAD_DIR . $done['stored_name']);
                }
                appJson(['error' => '"' . basename($upload['name']) . '": ' . $result['error']], 422);
            }
            $stored[] = $result;
        }
        // Escribir en un canal público es unirse a él
        if ($channel['type'] === 'public') {
            $chat->join((int)$channel['id'], $userId);
        }
        $messageId = $chat->addMessage((int)$channel['id'], $userId, $normalized['content'], $normalized['format']);
        foreach ($stored as $file) {
            $chat->addAttachment($messageId, (int)$channel['id'], $userId, $file);
        }
        $realtime->publish([RealtimeService::chatChannel((int)$channel['id'])], 'message.created', [
            'channelId' => (int)$channel['id'],
            'messageId' => $messageId,
            'userId' => $userId,
        ]);
        chatNotifyMentions($channel, $normalized['content'], $normalized['format']);
        appJson(['message' => chatMessagePayload($messageId)]);

    case 'edit_message':
        $message = $chat->findMessage((int)($_POST['message_id'] ?? 0));
        if ($message === null || $message['deleted_at'] !== null) {
            appJson(['error' => 'Mensaje no encontrado.'], 404);
        }
        $channel = chatChannelOrFail((int)$message['channel_id'], 'write');
        if ((int)$message['user_id'] !== $userId) {
            appJson(['error' => 'Solo puedes editar tus propios mensajes.'], 403);
        }
        $normalized = CommentContent::fromInput((string)($_POST['content'] ?? ''), 'html');
        if ($normalized['content'] === '' && ($chat->attachmentsFor([(int)$message['id']])[(int)$message['id']] ?? []) === []) {
            appJson(['error' => 'El mensaje no puede quedar vacío. Si quieres quitarlo, bórralo.'], 422);
        }
        $before = CommentContent::mentionedUserIds((string)$message['content'], (string)$message['content_format']);
        $chat->updateMessage((int)$message['id'], $normalized['content'], $normalized['format']);
        $realtime->publish([RealtimeService::chatChannel((int)$channel['id'])], 'message.updated', ['channelId' => (int)$channel['id'], 'messageId' => (int)$message['id']]);
        chatNotifyMentions($channel, $normalized['content'], $normalized['format'], $before);
        appJson(['message' => chatMessagePayload((int)$message['id'])]);

    case 'delete_message':
        $message = $chat->findMessage((int)($_POST['message_id'] ?? 0));
        if ($message === null || $message['deleted_at'] !== null) {
            appJson(['error' => 'Mensaje no encontrado.'], 404);
        }
        $channel = chatChannelOrFail((int)$message['channel_id']);
        $isAuthor = (int)$message['user_id'] === $userId && $channel['access'] === 'write';
        if (!$isAuthor && $role !== Permissions::ADMIN && !chatCanManage($channel)) {
            appJson(['error' => 'Solo quien lo escribió o quien gestiona el canal puede borrar este mensaje.'], 403);
        }
        $chat->deleteMessage((int)$message['id']);
        $realtime->publish([RealtimeService::chatChannel((int)$channel['id'])], 'message.deleted', ['channelId' => (int)$channel['id'], 'messageId' => (int)$message['id']]);
        appJson(['ok' => true]);

    case 'mark_read':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0));
        $messageId = min((int)($_POST['message_id'] ?? 0), $chat->lastMessageId((int)$channel['id']));
        if ($messageId > 0 && ($channel['type'] !== 'public' || $chat->isMember((int)$channel['id'], $userId))) {
            $chat->markRead((int)$channel['id'], $userId, $messageId);
        }
        appJson(['ok' => true]);

    case 'create_channel':
        $type = (string)($_POST['type'] ?? 'public') === 'private' ? 'private' : 'public';
        $memberIds = chatIdList($_POST['member_ids'] ?? '');
        $channelId = $chat->createChannel($agencyId, $userId, $type, (string)($_POST['name'] ?? ''), isset($_POST['description']) ? (string)$_POST['description'] : null, $memberIds);
        chatNotifyChannelsChanged($type === 'private' ? $memberIds : array_column($chat->staff($agencyId, $userId), 'id'));
        appJson(['channelId' => $channelId]);

    case 'open_dm':
        $otherId = (int)($_POST['user_id'] ?? 0);
        $channelId = $chat->openDirect($agencyId, $userId, $otherId);
        chatNotifyChannelsChanged([$otherId]);
        appJson(['channelId' => $channelId]);

    case 'open_project':
        $projectId = (int)($_POST['project_id'] ?? 0);
        if (!in_array($projectId, $visibleProjectIds, true)) {
            appJson(['error' => 'Proyecto no encontrado.'], 404);
        }
        $channelId = $chat->ensureProjectChannel($projectId);
        chatNotifyChannelsChanged([]);
        appJson(['channelId' => $channelId]);

    case 'join':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0));
        if ($channel['type'] !== 'public') {
            appJson(['error' => 'Solo puedes unirte por tu cuenta a canales públicos.'], 422);
        }
        $chat->join((int)$channel['id'], $userId);
        appJson(['ok' => true]);

    case 'leave':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0));
        if (!in_array($channel['type'], ['public', 'private'], true)) {
            appJson(['error' => 'No puedes salir de este tipo de conversación.'], 422);
        }
        if ($channel['type'] === 'private' && $chat->isOwner((int)$channel['id'], $userId) && count(array_filter($chat->members((int)$channel['id']), static fn(array $m): bool => $m['isOwner'])) <= 1 && count($chat->members((int)$channel['id'])) > 1) {
            appJson(['error' => 'Eres quien gestiona este canal privado: archívalo o pide a la administración que lo gestione antes de salir.'], 422);
        }
        $chat->leave((int)$channel['id'], $userId);
        chatNotifyChannelsChanged([]);
        appJson(['ok' => true]);

    case 'add_members':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0), 'write');
        if ($channel['type'] !== 'private' || !chatCanManage($channel)) {
            appJson(['error' => 'Solo quien gestiona un canal privado puede añadir personas.'], 403);
        }
        $ids = chatIdList($_POST['user_ids'] ?? '');
        $added = $chat->addMembers((int)$channel['id'], $agencyId, $ids);
        chatNotifyChannelsChanged($ids);
        appJson(['added' => $added, 'members' => $chat->members((int)$channel['id'])]);

    case 'remove_member':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0), 'write');
        $targetId = (int)($_POST['user_id'] ?? 0);
        if ($channel['type'] !== 'private' || !chatCanManage($channel) || $targetId === $userId) {
            appJson(['error' => 'No puedes quitar a esa persona.'], 403);
        }
        $chat->leave((int)$channel['id'], $targetId);
        chatNotifyChannelsChanged([$targetId]);
        appJson(['members' => $chat->members((int)$channel['id'])]);

    case 'update_channel':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0), 'write');
        if (!chatCanManage($channel)) {
            appJson(['error' => 'Solo quien gestiona el canal puede editarlo.'], 403);
        }
        $chat->update((int)$channel['id'], $agencyId, (string)($_POST['name'] ?? ''), isset($_POST['description']) ? (string)$_POST['description'] : null);
        $realtime->publish([RealtimeService::chatChannel((int)$channel['id'])], 'channel.updated', ['channelId' => (int)$channel['id']]);
        appJson(['ok' => true]);

    case 'archive':
        $channel = chatChannelOrFail((int)($_POST['channel'] ?? 0), 'write');
        if (!chatCanManage($channel)) {
            appJson(['error' => 'Solo quien gestiona el canal puede archivarlo.'], 403);
        }
        $chat->archive((int)$channel['id']);
        $realtime->publish([RealtimeService::chatChannel((int)$channel['id'])], 'channel.archived', ['channelId' => (int)$channel['id']]);
        appJson(['ok' => true]);
}

appJson(['error' => 'Acción no válida.'], 400);
