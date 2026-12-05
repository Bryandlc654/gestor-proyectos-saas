<?php

namespace App\Repository;

use App\Security\Permissions;
use PDO;

/**
 * Chat del equipo: canales (públicos, privados, de proyecto y mensajes directos), miembros y mensajes.
 *
 * Reglas de acceso (los clientes nunca entran):
 *  - público: cualquier persona del equipo de la agencia (para contar no leídos hay que unirse)
 *  - privado y directo: solo sus miembros
 *  - proyecto: quien puede ver el proyecto; escribe la agencia dueña y los invitados que colaboran
 */
final class ChatRepository
{
    public const TYPES = ['public', 'private', 'project', 'dm'];
    public const PAGE_SIZE = 50;
    public const MAX_NAME = 80;
    public const MAX_DESCRIPTION = 255;

    public function __construct(private readonly PDO $db)
    {
    }

    // ------------------------------------------------------------------ canales

    public function find(int $channelId): ?array
    {
        $stmt = $this->db->prepare('SELECT * FROM chat_channels WHERE id = ?');
        $stmt->execute([$channelId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    public function isMember(int $channelId, int $userId): bool
    {
        $stmt = $this->db->prepare('SELECT 1 FROM chat_channel_members WHERE channel_id = ? AND user_id = ?');
        $stmt->execute([$channelId, $userId]);
        return (bool)$stmt->fetchColumn();
    }

    /**
     * Nivel de acceso a un canal: 'none', 'read' o 'write'.
     *
     * @param array<int, string> $projectLevels nivel de acceso por proyecto visible ('owner', 'collaborate', 'view'…)
     */
    public function access(array $channel, int $userId, string $role, int $agencyId, array $projectLevels): string
    {
        if ($role === Permissions::CLIENTE || $channel['archived_at'] !== null) {
            return 'none';
        }
        return match ((string)$channel['type']) {
            'public' => (int)$channel['agency_id'] === $agencyId ? 'write' : 'none',
            'private', 'dm' => $this->isMember((int)$channel['id'], $userId) ? 'write' : 'none',
            'project' => match ($projectLevels[(int)$channel['project_id']] ?? null) {
                null => 'none',
                'owner', 'collaborate' => 'write',
                default => 'read',
            },
            default => 'none',
        };
    }

    /**
     * Canales que la persona ve, con sus no leídos.
     *
     * @param int[] $visibleProjectIds
     * @return list<array<string, mixed>>
     */
    public function channelsFor(int $userId, int $agencyId, array $visibleProjectIds): array
    {
        $projectIds = array_values(array_unique(array_map('intval', $visibleProjectIds)));
        $projectClause = $projectIds === [] ? '0' : 'c.project_id IN (' . implode(',', array_fill(0, count($projectIds), '?')) . ')';

        $stmt = $this->db->prepare("
            SELECT c.id, c.type, c.name, c.description, c.project_id, c.agency_id, c.created_by,
                   c.last_message_at, c.created_at,
                   p.name AS project_name, p.color AS project_color,
                   (m.user_id IS NOT NULL) AS is_member,
                   COALESCE(m.muted, 0) AS muted,
                   CASE WHEN m.user_id IS NOT NULL OR c.type = 'project' THEN (
                       SELECT COUNT(*) FROM chat_messages cm
                       WHERE cm.channel_id = c.id
                         AND cm.id > COALESCE(m.last_read_message_id, 0)
                         AND cm.deleted_at IS NULL
                         AND (cm.user_id IS NULL OR cm.user_id <> ?)
                   ) ELSE 0 END AS unread,
                   dmu.id AS dm_user_id, dmu.name AS dm_user_name
            FROM chat_channels c
            LEFT JOIN chat_channel_members m ON m.channel_id = c.id AND m.user_id = ?
            LEFT JOIN projects p ON p.id = c.project_id
            LEFT JOIN users dmu ON c.type = 'dm' AND dmu.id = (
                SELECT m2.user_id FROM chat_channel_members m2
                WHERE m2.channel_id = c.id AND m2.user_id <> ?
                ORDER BY m2.user_id LIMIT 1
            )
            WHERE c.archived_at IS NULL
              AND (
                    (c.type = 'public' AND c.agency_id = ?)
                 OR (c.type IN ('private', 'dm') AND m.user_id IS NOT NULL)
                 OR (c.type = 'project' AND {$projectClause})
              )
            ORDER BY c.last_message_at IS NULL, c.last_message_at DESC, c.id DESC
        ");
        $stmt->execute([$userId, $userId, $userId, $agencyId, ...$projectIds]);

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'type' => (string)$row['type'],
            'name' => $row['name'] !== null ? (string)$row['name'] : null,
            'description' => $row['description'] !== null ? (string)$row['description'] : null,
            'projectId' => $row['project_id'] !== null ? (int)$row['project_id'] : null,
            'projectName' => $row['project_name'] !== null ? (string)$row['project_name'] : null,
            'projectColor' => $row['project_color'] !== null ? (string)$row['project_color'] : null,
            'dmUserId' => $row['dm_user_id'] !== null ? (int)$row['dm_user_id'] : null,
            'dmUserName' => $row['dm_user_name'] !== null ? (string)$row['dm_user_name'] : null,
            'createdBy' => $row['created_by'] !== null ? (int)$row['created_by'] : null,
            'isMember' => (bool)$row['is_member'],
            'muted' => (bool)$row['muted'],
            'unread' => (int)$row['unread'],
            'lastMessageAt' => $row['last_message_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** Canal público o privado nuevo; quien lo crea queda como dueño. */
    public function createChannel(int $agencyId, int $userId, string $type, string $name, ?string $description, array $memberIds = []): int
    {
        if (!in_array($type, ['public', 'private'], true)) {
            throw new \DomainException('Tipo de canal no válido.');
        }
        $name = $this->normalizeName($name);
        $description = $description !== null ? mb_substr(trim($description), 0, self::MAX_DESCRIPTION) : null;

        $stmt = $this->db->prepare('SELECT 1 FROM chat_channels WHERE agency_id = ? AND name = ?');
        $stmt->execute([$agencyId, $name]);
        if ($stmt->fetchColumn()) {
            throw new \DomainException('Ya existe un canal con ese nombre.');
        }

        $this->db->beginTransaction();
        try {
            $this->db->prepare('INSERT INTO chat_channels (agency_id, type, name, description, created_by) VALUES (?, ?, ?, ?, ?)')
                ->execute([$agencyId, $type, $name, $description !== '' ? $description : null, $userId]);
            $channelId = (int)$this->db->lastInsertId();
            $this->addMemberRow($channelId, $userId, 'owner');
            if ($type === 'private') {
                foreach ($this->staffIds($agencyId, $memberIds) as $memberId) {
                    if ($memberId !== $userId) {
                        $this->addMemberRow($channelId, $memberId, 'member');
                    }
                }
            }
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
        return $channelId;
    }

    /** Canal del proyecto (se crea la primera vez que alguien lo abre). */
    public function ensureProjectChannel(int $projectId): int
    {
        $stmt = $this->db->prepare('SELECT id FROM chat_channels WHERE project_id = ?');
        $stmt->execute([$projectId]);
        $id = $stmt->fetchColumn();
        if ($id !== false) {
            return (int)$id;
        }
        $stmt = $this->db->prepare('SELECT agency_id FROM projects WHERE id = ?');
        $stmt->execute([$projectId]);
        $agencyId = $stmt->fetchColumn();
        if ($agencyId === false) {
            throw new \DomainException('Proyecto no encontrado.');
        }
        $this->db->prepare("INSERT IGNORE INTO chat_channels (agency_id, type, project_id) VALUES (?, 'project', ?)")
            ->execute([(int)$agencyId, $projectId]);
        $stmt = $this->db->prepare('SELECT id FROM chat_channels WHERE project_id = ?');
        $stmt->execute([$projectId]);
        return (int)$stmt->fetchColumn();
    }

    /** Conversación directa entre dos personas del equipo de la agencia (se reutiliza si ya existe). */
    public function openDirect(int $agencyId, int $userId, int $otherUserId): int
    {
        if ($otherUserId === $userId || $this->staffIds($agencyId, [$otherUserId]) === []) {
            throw new \DomainException('Persona no válida para un mensaje directo.');
        }
        $key = min($userId, $otherUserId) . ':' . max($userId, $otherUserId);
        $stmt = $this->db->prepare("SELECT id FROM chat_channels WHERE agency_id = ? AND dm_key = ?");
        $stmt->execute([$agencyId, $key]);
        $id = $stmt->fetchColumn();
        if ($id !== false) {
            return (int)$id;
        }

        $this->db->beginTransaction();
        try {
            $this->db->prepare("INSERT INTO chat_channels (agency_id, type, dm_key, created_by) VALUES (?, 'dm', ?, ?)")
                ->execute([$agencyId, $key, $userId]);
            $channelId = (int)$this->db->lastInsertId();
            $this->addMemberRow($channelId, $userId, 'member');
            $this->addMemberRow($channelId, $otherUserId, 'member');
            $this->db->commit();
        } catch (\PDOException $e) {
            $this->db->rollBack();
            // Otra petición la creó a la vez: se usa esa
            $stmt->execute([$agencyId, $key]);
            $id = $stmt->fetchColumn();
            if ($id === false) {
                throw $e;
            }
            return (int)$id;
        }
        return $channelId;
    }

    public function join(int $channelId, int $userId): void
    {
        $this->addMemberRow($channelId, $userId, 'member');
    }

    public function leave(int $channelId, int $userId): void
    {
        $this->db->prepare('DELETE FROM chat_channel_members WHERE channel_id = ? AND user_id = ?')->execute([$channelId, $userId]);
    }

    /** @param int[] $userIds solo se añaden personas del equipo de la agencia */
    public function addMembers(int $channelId, int $agencyId, array $userIds): int
    {
        $added = 0;
        foreach ($this->staffIds($agencyId, $userIds) as $memberId) {
            if (!$this->isMember($channelId, $memberId)) {
                $this->addMemberRow($channelId, $memberId, 'member');
                $added++;
            }
        }
        return $added;
    }

    public function archive(int $channelId): void
    {
        $this->db->prepare('UPDATE chat_channels SET archived_at = NOW() WHERE id = ? AND archived_at IS NULL')->execute([$channelId]);
    }

    public function update(int $channelId, int $agencyId, string $name, ?string $description): void
    {
        $name = $this->normalizeName($name);
        $stmt = $this->db->prepare('SELECT 1 FROM chat_channels WHERE agency_id = ? AND name = ? AND id <> ?');
        $stmt->execute([$agencyId, $name, $channelId]);
        if ($stmt->fetchColumn()) {
            throw new \DomainException('Ya existe un canal con ese nombre.');
        }
        $description = $description !== null ? mb_substr(trim($description), 0, self::MAX_DESCRIPTION) : null;
        $this->db->prepare('UPDATE chat_channels SET name = ?, description = ? WHERE id = ?')
            ->execute([$name, $description !== '' ? $description : null, $channelId]);
    }

    /** @return list<array{id: int, name: string, role: string, isOwner: bool}> */
    public function members(int $channelId): array
    {
        $stmt = $this->db->prepare('
            SELECT u.id, u.name, u.role, m.role AS member_role
            FROM chat_channel_members m
            INNER JOIN users u ON u.id = m.user_id
            WHERE m.channel_id = ?
            ORDER BY m.role = \'owner\' DESC, u.name
        ');
        $stmt->execute([$channelId]);
        return array_map(static fn(array $r): array => [
            'id' => (int)$r['id'],
            'name' => (string)$r['name'],
            'role' => (string)$r['role'],
            'isOwner' => $r['member_role'] === 'owner',
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function isOwner(int $channelId, int $userId): bool
    {
        $stmt = $this->db->prepare("SELECT 1 FROM chat_channel_members WHERE channel_id = ? AND user_id = ? AND role = 'owner'");
        $stmt->execute([$channelId, $userId]);
        return (bool)$stmt->fetchColumn();
    }

    /** Personas del equipo de la agencia (para mensajes directos y canales privados). @return list<array{id: int, name: string, role: string}> */
    public function staff(int $agencyId, int $exceptUserId = 0): array
    {
        $stmt = $this->db->prepare("SELECT id, name, role FROM users WHERE agency_id = ? AND role <> 'cliente' AND id <> ? ORDER BY name");
        $stmt->execute([$agencyId, $exceptUserId]);
        return array_map(static fn(array $r): array => ['id' => (int)$r['id'], 'name' => (string)$r['name'], 'role' => (string)$r['role']], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    // ------------------------------------------------------------------ mensajes

    /**
     * Mensajes de un canal en orden de llegada. Sin cursor: los últimos. Con $beforeId: los anteriores.
     * Con $afterId: los posteriores (hasta 200).
     *
     * @return list<array<string, mixed>>
     */
    public function messages(int $channelId, ?int $beforeId = null, ?int $afterId = null, int $limit = self::PAGE_SIZE): array
    {
        $limit = max(1, min($afterId !== null ? 200 : self::PAGE_SIZE, $limit));
        $where = 'm.channel_id = ? AND m.deleted_at IS NULL';
        $params = [$channelId];
        if ($beforeId !== null) {
            $where .= ' AND m.id < ?';
            $params[] = $beforeId;
        }
        if ($afterId !== null) {
            $where .= ' AND m.id > ?';
            $params[] = $afterId;
        }
        $order = $afterId !== null ? 'ASC' : 'DESC';
        $stmt = $this->db->prepare("
            SELECT m.id, m.user_id, m.content, m.content_format, m.created_at, m.edited_at, u.name AS user_name
            FROM chat_messages m
            LEFT JOIN users u ON u.id = m.user_id
            WHERE {$where}
            ORDER BY m.id {$order}
            LIMIT {$limit}
        ");
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return $afterId !== null ? $rows : array_reverse($rows);
    }

    public function addMessage(int $channelId, int $userId, string $content, string $format): int
    {
        $this->db->prepare('INSERT INTO chat_messages (channel_id, user_id, content, content_format) VALUES (?, ?, ?, ?)')
            ->execute([$channelId, $userId, $content, $format]);
        $messageId = (int)$this->db->lastInsertId();
        $this->db->prepare('UPDATE chat_channels SET last_message_at = NOW() WHERE id = ?')->execute([$channelId]);
        // Lo propio cuenta como leído
        $this->markRead($channelId, $userId, $messageId);
        return $messageId;
    }

    /** Un mensaje (aunque esté borrado: quien llama decide) con el nombre de su autor. */
    public function findMessage(int $messageId): ?array
    {
        $stmt = $this->db->prepare('
            SELECT m.id, m.channel_id, m.user_id, m.content, m.content_format, m.created_at, m.edited_at, m.deleted_at, u.name AS user_name
            FROM chat_messages m
            LEFT JOIN users u ON u.id = m.user_id
            WHERE m.id = ?
        ');
        $stmt->execute([$messageId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    public function updateMessage(int $messageId, string $content, string $format): void
    {
        $this->db->prepare('UPDATE chat_messages SET content = ?, content_format = ?, edited_at = NOW() WHERE id = ? AND deleted_at IS NULL')
            ->execute([$content, $format, $messageId]);
    }

    /** Borrado lógico: deja de mostrarse (y sus adjuntos dejan de servirse) pero queda registrado. */
    public function deleteMessage(int $messageId): void
    {
        $this->db->prepare('UPDATE chat_messages SET deleted_at = NOW() WHERE id = ? AND deleted_at IS NULL')->execute([$messageId]);
    }

    /** @param array{stored_name: string, original_name: string, size: int, mime: string} $file */
    public function addAttachment(int $messageId, int $channelId, int $userId, array $file): int
    {
        $this->db->prepare('INSERT INTO chat_attachments (message_id, channel_id, user_id, stored_name, original_name, size, mime) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$messageId, $channelId, $userId, $file['stored_name'], mb_substr($file['original_name'], 0, 255), (int)$file['size'], mb_substr($file['mime'], 0, 120)]);
        return (int)$this->db->lastInsertId();
    }

    /**
     * Adjuntos de varios mensajes, agrupados por mensaje.
     *
     * @param int[] $messageIds
     * @return array<int, list<array{id: int, name: string, size: int, mime: string}>>
     */
    public function attachmentsFor(array $messageIds): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $messageIds))));
        if ($ids === []) {
            return [];
        }
        $stmt = $this->db->prepare('SELECT id, message_id, original_name, size, mime FROM chat_attachments WHERE message_id IN (' . implode(',', array_fill(0, count($ids), '?')) . ') ORDER BY id');
        $stmt->execute($ids);
        $grouped = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $grouped[(int)$row['message_id']][] = ['id' => (int)$row['id'], 'name' => (string)$row['original_name'], 'size' => (int)$row['size'], 'mime' => (string)$row['mime']];
        }
        return $grouped;
    }

    /** Un adjunto con el estado de su mensaje (para comprobar el acceso antes de entregarlo). */
    public function findAttachment(int $attachmentId): ?array
    {
        $stmt = $this->db->prepare('
            SELECT a.*, m.deleted_at AS message_deleted_at
            FROM chat_attachments a
            JOIN chat_messages m ON m.id = a.message_id
            WHERE a.id = ?
        ');
        $stmt->execute([$attachmentId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    /** Mensajes enviados por la persona en los últimos $seconds segundos (límite de frecuencia). */
    public function recentCount(int $userId, int $seconds = 60): int
    {
        $stmt = $this->db->prepare('SELECT COUNT(*) FROM chat_messages WHERE user_id = ? AND created_at >= (NOW() - INTERVAL ? SECOND)');
        $stmt->execute([$userId, $seconds]);
        return (int)$stmt->fetchColumn();
    }

    /** Marca como leído hasta $messageId (nunca retrocede). Crea la fila de miembro si no existía (canal de proyecto). */
    public function markRead(int $channelId, int $userId, int $messageId): void
    {
        $this->db->prepare('
            INSERT INTO chat_channel_members (channel_id, user_id, role, last_read_message_id) VALUES (?, ?, \'member\', ?)
            ON DUPLICATE KEY UPDATE last_read_message_id = GREATEST(last_read_message_id, VALUES(last_read_message_id))
        ')->execute([$channelId, $userId, $messageId]);
    }

    public function lastMessageId(int $channelId): int
    {
        $stmt = $this->db->prepare('SELECT COALESCE(MAX(id), 0) FROM chat_messages WHERE channel_id = ?');
        $stmt->execute([$channelId]);
        return (int)$stmt->fetchColumn();
    }

    // ------------------------------------------------------------------ auxiliares

    private function addMemberRow(int $channelId, int $userId, string $role): void
    {
        // Al unirse, lo anterior no cuenta como no leído
        $this->db->prepare('
            INSERT IGNORE INTO chat_channel_members (channel_id, user_id, role, last_read_message_id)
            VALUES (?, ?, ?, (SELECT COALESCE(MAX(id), 0) FROM chat_messages WHERE channel_id = ?))
        ')->execute([$channelId, $userId, $role, $channelId]);
    }

    /** @param int[] $userIds @return list<int> los que son del equipo (no clientes) de la agencia */
    private function staffIds(int $agencyId, array $userIds): array
    {
        $ids = array_values(array_unique(array_filter(array_map('intval', $userIds), static fn(int $id): bool => $id > 0)));
        if ($ids === []) {
            return [];
        }
        $stmt = $this->db->prepare('SELECT id FROM users WHERE agency_id = ? AND role <> \'cliente\' AND id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')');
        $stmt->execute([$agencyId, ...$ids]);
        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }

    private function normalizeName(string $name): string
    {
        $name = trim(ltrim(trim(preg_replace('/\s+/u', ' ', $name) ?? ''), '#'));
        if ($name === '' || mb_strlen($name) > self::MAX_NAME) {
            throw new \DomainException('El nombre del canal es obligatorio y no puede superar ' . self::MAX_NAME . ' caracteres.');
        }
        return $name;
    }
}
