<?php

namespace App\Service;

use App\Repository\ActivityRepository;
use App\Security\UrlValidator;
use App\Support\ApiException;
use DomainException;
use PDO;
use Throwable;

/**
 * Aprobaciones de entregables por parte del cliente.
 *
 * - El equipo publica una solicitud con su versión 1 (archivo y/o enlace) y se avisa a los clientes del proyecto.
 * - El cliente aprueba o pide cambios sobre la versión vigente; pedir cambios exige un comentario.
 * - El equipo sube una nueva versión y la solicitud vuelve a "pendiente".
 * - Un admin/PM puede registrar la decisión "en nombre del cliente" (queda marcada como tal).
 * - Todo queda en approval_events, que solo se inserta (nunca se edita): es la constancia de la aprobación.
 *
 * Las comprobaciones de acceso al proyecto las hace el endpoint; este servicio valida el estado y los datos.
 */
final class ApprovalService
{
    public const STATUSES = ['pending', 'approved', 'changes_requested', 'cancelled'];

    public function __construct(
        private readonly PDO $db,
        private readonly ActivityRepository $activity,
        private readonly ?NotificationService $notifications = null,
    ) {
    }

    /** @return array<int, array<string, mixed>> */
    public function listForProject(int $projectId, bool $forClient = false): array
    {
        $stmt = $this->db->prepare('
            SELECT r.*, IF(' . ($forClient ? 't.client_hidden = 1' : '0') . ', NULL, t.title) AS task_title, cu.name AS created_by_name, du.name AS decided_by_name
            FROM approval_requests r
            LEFT JOIN tasks t ON t.id = r.task_id
            LEFT JOIN users cu ON cu.id = r.created_by
            LEFT JOIN users du ON du.id = r.decided_by
            WHERE r.project_id = ?
            ORDER BY FIELD(r.status, \'pending\', \'changes_requested\', \'approved\', \'cancelled\'), r.updated_at DESC
            LIMIT 300
        ');
        $stmt->execute([$projectId]);
        $requests = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if ($requests === []) {
            return [];
        }

        $ids = array_map(static fn(array $row): int => (int)$row['id'], $requests);
        $in = implode(',', array_fill(0, count($ids), '?'));

        $versions = [];
        $stmt = $this->db->prepare("
            SELECT v.*, u.name AS user_name FROM approval_versions v
            LEFT JOIN users u ON u.id = v.created_by
            WHERE v.request_id IN ($in) ORDER BY v.version_number DESC
        ");
        $stmt->execute($ids);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $versions[(int)$row['request_id']][] = $this->presentVersion($row);
        }

        $events = [];
        $stmt = $this->db->prepare("
            SELECT e.*, u.name AS current_user_name FROM approval_events e
            LEFT JOIN users u ON u.id = e.user_id
            WHERE e.request_id IN ($in) ORDER BY e.id ASC
        ");
        $stmt->execute($ids);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $events[(int)$row['request_id']][] = [
                'id' => (int)$row['id'],
                'version' => (int)$row['version_number'],
                'action' => $row['action'],
                'comment' => $row['comment'],
                'user' => $row['current_user_name'] ?? $row['user_name'],
                'onBehalf' => (bool)$row['on_behalf'],
                'createdAt' => $row['created_at'],
            ];
        }

        return array_map(fn(array $row): array => [
            'id' => (int)$row['id'],
            'title' => $row['title'],
            'description' => $row['description'],
            'status' => $row['status'],
            'currentVersion' => (int)$row['current_version'],
            'dueDate' => $row['due_date'],
            'task' => $row['task_id'] !== null ? ['id' => (int)$row['task_id'], 'title' => $row['task_title']] : null,
            'createdBy' => $row['created_by_name'],
            'decidedBy' => $row['decided_by_name'],
            'decidedAt' => $row['decided_at'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
            'versions' => $versions[(int)$row['id']] ?? [],
            'events' => $events[(int)$row['id']] ?? [],
        ], $requests);
    }

    /** @return array<string, mixed>|null fila de la versión con su project_id, para descargas */
    public function versionFile(int $versionId): ?array
    {
        $stmt = $this->db->prepare('
            SELECT v.*, r.project_id FROM approval_versions v
            INNER JOIN approval_requests r ON r.id = v.request_id
            WHERE v.id = ?
        ');
        $stmt->execute([$versionId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row === false ? null : $row;
    }

    /** @return array<string, mixed> */
    public function find(int $requestId, int $projectId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM approval_requests WHERE id = ? AND project_id = ?');
        $stmt->execute([$requestId, $projectId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row === false) {
            throw new ApiException(404, 'approval_not_found', 'Solicitud de aprobación no encontrada.');
        }

        return $row;
    }

    /**
     * @param array<string, mixed> $input title, description, due_date, task_id, link_url, note
     * @param array{original_name: string, stored_name: string, size: int, mime: string}|null $upload
     */
    public function create(int $agencyId, int $projectId, int $userId, string $userName, string $projectName, array $input, ?array $upload): int
    {
        $title = trim((string)($input['title'] ?? ''));
        $description = trim((string)($input['description'] ?? ''));
        $dueDate = trim((string)($input['due_date'] ?? ''));
        $taskId = (int)($input['task_id'] ?? 0);
        $linkUrl = $this->validLink((string)($input['link_url'] ?? ''));

        if ($title === '' || mb_strlen($title) > 180) {
            throw new DomainException('El título es obligatorio (máximo 180 caracteres).');
        }
        if (mb_strlen($description) > 20000) {
            throw new DomainException('La descripción es demasiado larga.');
        }
        if ($dueDate !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate)) {
            throw new DomainException('La fecha límite no es válida.');
        }
        if ($linkUrl === null && $upload === null) {
            throw new DomainException('Adjunta un archivo o indica un enlace al entregable.');
        }
        if ($taskId > 0) {
            $stmt = $this->db->prepare('SELECT 1 FROM tasks WHERE id = ? AND project_id = ?');
            $stmt->execute([$taskId, $projectId]);
            if (!$stmt->fetchColumn()) {
                throw new DomainException('La tarea no pertenece a este proyecto.');
            }
        }

        $this->db->beginTransaction();
        try {
            $this->db->prepare('
                INSERT INTO approval_requests (agency_id, project_id, task_id, title, description, due_date, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            ')->execute([$agencyId, $projectId, $taskId > 0 ? $taskId : null, $title, $description !== '' ? $description : null, $dueDate !== '' ? $dueDate : null, $userId]);
            $id = (int)$this->db->lastInsertId();
            $this->insertVersion($id, 1, $userId, (string)($input['note'] ?? ''), $linkUrl, $upload);
            $this->event($id, 1, $userId, $userName, 'submitted', null, false);
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        $this->activity->logByUser($userId, $projectId, 'approval.created', 'Solicitó la aprobación de "' . $title . '"');
        $this->notifyClients($agencyId, $projectId, 'Nuevo entregable para aprobar', $userName . ' compartió "' . $title . '" en ' . $projectName . ' y espera tu aprobación.');

        return $id;
    }

    /** @param array{original_name: string, stored_name: string, size: int, mime: string}|null $upload */
    public function addVersion(int $agencyId, int $projectId, int $requestId, int $userId, string $userName, string $projectName, string $note, string $link, ?array $upload): int
    {
        $request = $this->find($requestId, $projectId);
        if ($request['status'] === 'cancelled') {
            throw new DomainException('La solicitud está cancelada.');
        }
        $linkUrl = $this->validLink($link);
        if ($linkUrl === null && $upload === null) {
            throw new DomainException('Adjunta un archivo o indica un enlace para la nueva versión.');
        }
        if (mb_strlen($note) > 5000) {
            throw new DomainException('La nota de la versión es demasiado larga.');
        }

        $this->db->beginTransaction();
        try {
            $lock = $this->db->prepare('SELECT current_version FROM approval_requests WHERE id = ? FOR UPDATE');
            $lock->execute([$requestId]);
            $version = (int)$lock->fetchColumn() + 1;
            $this->insertVersion($requestId, $version, $userId, $note, $linkUrl, $upload);
            $this->db->prepare("
                UPDATE approval_requests SET current_version = ?, status = 'pending', decided_by = NULL, decided_at = NULL WHERE id = ?
            ")->execute([$version, $requestId]);
            $this->event($requestId, $version, $userId, $userName, 'submitted', $note !== '' ? $note : null, false);
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        $this->activity->logByUser($userId, $projectId, 'approval.version', 'Subió la versión ' . $version . ' de "' . $request['title'] . '"');
        $this->notifyClients($agencyId, $projectId, 'Nueva versión para aprobar', $userName . ' subió la versión ' . $version . ' de "' . $request['title'] . '" en ' . $projectName . '.');

        return $version;
    }

    /**
     * Decisión sobre la versión vigente. $version protege de aprobar algo distinto a lo que se vio:
     * si mientras tanto se subió otra versión, la decisión se rechaza.
     */
    public function decide(int $agencyId, int $projectId, int $requestId, int $version, string $decision, string $comment, int $userId, string $userName, bool $onBehalf): void
    {
        if (!in_array($decision, ['approved', 'changes_requested'], true)) {
            throw new DomainException('Decisión no válida.');
        }
        $comment = trim($comment);
        if ($decision === 'changes_requested' && $comment === '') {
            throw new DomainException('Describe qué cambios necesitas.');
        }
        if ($onBehalf && $comment === '') {
            throw new DomainException('Indica cómo te comunicó el cliente su decisión (correo, reunión, llamada…).');
        }
        if (mb_strlen($comment) > 5000) {
            throw new DomainException('El comentario es demasiado largo.');
        }

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare('SELECT * FROM approval_requests WHERE id = ? AND project_id = ? FOR UPDATE');
            $stmt->execute([$requestId, $projectId]);
            $request = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($request === false) {
                throw new ApiException(404, 'approval_not_found', 'Solicitud de aprobación no encontrada.');
            }
            if ($request['status'] !== 'pending') {
                throw new DomainException('Esta solicitud ya no está pendiente de aprobación.');
            }
            if ((int)$request['current_version'] !== $version) {
                throw new DomainException('Se subió una versión más reciente. Recarga y revisa la versión ' . (int)$request['current_version'] . '.');
            }
            $this->db->prepare('UPDATE approval_requests SET status = ?, decided_by = ?, decided_at = NOW() WHERE id = ?')
                ->execute([$decision, $userId, $requestId]);
            $this->event($requestId, $version, $userId, $userName, $decision, $comment !== '' ? $comment : null, $onBehalf);
            $this->db->commit();
        } catch (Throwable $e) {
            if ($this->db->inTransaction()) {
                $this->db->rollBack();
            }
            throw $e;
        }

        $label = $decision === 'approved' ? 'aprobó' : 'pidió cambios en';
        $suffix = $onBehalf ? ' (registrado en nombre del cliente)' : '';
        $this->activity->logByUser($userId, $projectId, 'approval.' . $decision, ucfirst($label) . ' "' . $request['title'] . '" v' . $version . $suffix);

        if ($this->notifications !== null && !$onBehalf) {
            $title = $decision === 'approved' ? 'Entregable aprobado' : 'El cliente pidió cambios';
            $message = $userName . ' ' . $label . ' "' . $request['title'] . '" (v' . $version . ').' . ($comment !== '' ? ' «' . mb_substr($comment, 0, 200) . '»' : '');
            $url = $this->url($projectId);
            if ($request['created_by'] !== null) {
                $this->notifications->notifyUser((int)$request['created_by'], $agencyId, 'approval.decided', $title, $message, $url, true);
            }
            $this->notifications->notifyAgencyAdmins($agencyId, 'approval.decided', $title, $message, $url, false, $request['created_by'] !== null ? (int)$request['created_by'] : null);
        }
    }

    public function comment(int $projectId, int $requestId, string $comment, int $userId, string $userName): void
    {
        $request = $this->find($requestId, $projectId);
        $comment = trim($comment);
        if ($comment === '' || mb_strlen($comment) > 5000) {
            throw new DomainException('Escribe un comentario (máximo 5000 caracteres).');
        }
        $this->event($requestId, (int)$request['current_version'], $userId, $userName, 'comment', $comment, false);
    }

    public function cancel(int $projectId, int $requestId, int $userId, string $userName): void
    {
        $request = $this->find($requestId, $projectId);
        if ($request['status'] === 'cancelled') {
            return;
        }
        $this->db->prepare("UPDATE approval_requests SET status = 'cancelled' WHERE id = ?")->execute([$requestId]);
        $this->event($requestId, (int)$request['current_version'], $userId, $userName, 'cancelled', null, false);
        $this->activity->logByUser($userId, $projectId, 'approval.cancelled', 'Canceló la solicitud de aprobación "' . $request['title'] . '"');
    }

    /** @return array<int, string> stored_name de los archivos, para borrarlos del disco */
    public function delete(int $projectId, int $requestId, int $userId): array
    {
        $request = $this->find($requestId, $projectId);
        if ($request['status'] === 'approved') {
            throw new DomainException('Una solicitud aprobada no se puede eliminar: es la constancia de la aprobación. Puedes cancelarla.');
        }
        $stmt = $this->db->prepare('SELECT stored_name FROM approval_versions WHERE request_id = ? AND stored_name IS NOT NULL');
        $stmt->execute([$requestId]);
        $files = $stmt->fetchAll(PDO::FETCH_COLUMN);
        $this->db->prepare('DELETE FROM approval_requests WHERE id = ?')->execute([$requestId]);
        $this->activity->logByUser($userId, $projectId, 'approval.deleted', 'Eliminó la solicitud de aprobación "' . $request['title'] . '"');

        return array_map('strval', $files);
    }

    /** Número de solicitudes pendientes del proyecto (para el contador de la pestaña). */
    public function pendingCount(int $projectId): int
    {
        $stmt = $this->db->prepare("SELECT COUNT(*) FROM approval_requests WHERE project_id = ? AND status = 'pending'");
        $stmt->execute([$projectId]);

        return (int)$stmt->fetchColumn();
    }

    // ---------------------------------------------------------------------------------------------

    private function insertVersion(int $requestId, int $version, int $userId, string $note, ?string $linkUrl, ?array $upload): void
    {
        $note = trim($note);
        $this->db->prepare('
            INSERT INTO approval_versions (request_id, version_number, note, link_url, original_name, stored_name, file_size, file_type, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ')->execute([
            $requestId,
            $version,
            $note !== '' ? mb_substr($note, 0, 5000) : null,
            $linkUrl,
            $upload['original_name'] ?? null,
            $upload['stored_name'] ?? null,
            $upload['size'] ?? null,
            $upload['mime'] ?? null,
            $userId,
        ]);
    }

    private function event(int $requestId, int $version, int $userId, string $userName, string $action, ?string $comment, bool $onBehalf): void
    {
        $this->db->prepare('
            INSERT INTO approval_events (request_id, version_number, user_id, user_name, action, comment, on_behalf, ip)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ')->execute([
            $requestId,
            $version,
            $userId,
            mb_substr($userName, 0, 150),
            $action,
            $comment,
            $onBehalf ? 1 : 0,
            substr((string)($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? ''), 0, 45) ?: null,
        ]);
    }

    private function validLink(string $link): ?string
    {
        $link = trim($link);
        if ($link === '') {
            return null;
        }
        if (!preg_match('~^[a-z][a-z0-9+.-]*://~i', $link)) {
            $link = 'https://' . $link;
        }
        if (mb_strlen($link) > 500 || !UrlValidator::isSafe($link)) {
            throw new DomainException('El enlace no es válido (usa una dirección http:// o https://).');
        }

        return $link;
    }

    private function presentVersion(array $row): array
    {
        $hasFile = !empty($row['stored_name']);
        $id = (int)$row['id'];

        return [
            'id' => $id,
            'version' => (int)$row['version_number'],
            'note' => $row['note'],
            'linkUrl' => $row['link_url'],
            'fileName' => $hasFile ? $row['original_name'] : null,
            'fileSize' => $hasFile ? (int)$row['file_size'] : null,
            'fileType' => $hasFile ? $row['file_type'] : null,
            'downloadUrl' => $hasFile ? '/api/app/approvals.php?action=download&version_id=' . $id : null,
            'previewUrl' => $hasFile && \App\Upload\AttachmentStorage::previewContentType($row['file_type']) !== null
                ? '/api/app/approvals.php?action=view&version_id=' . $id
                : null,
            'user' => $row['user_name'],
            'createdAt' => $row['created_at'],
        ];
    }

    private function notifyClients(int $agencyId, int $projectId, string $title, string $message): void
    {
        if ($this->notifications === null) {
            return;
        }
        $stmt = $this->db->prepare("
            SELECT DISTINCT u.id FROM project_members pm
            INNER JOIN users u ON u.id = pm.user_id
            WHERE pm.project_id = ? AND (u.role = 'cliente' OR pm.role = 'cliente')
        ");
        $stmt->execute([$projectId]);
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $clientId) {
            $this->notifications->notifyUser((int)$clientId, $agencyId, 'approval.requested', $title, $message, $this->url($projectId), true);
        }
    }

    private function url(int $projectId): string
    {
        return '/app/projects/' . $projectId . '?tab=aprobaciones';
    }
}
