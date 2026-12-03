<?php

namespace App\Service;

use App\Support\ApiException;
use App\Support\HtmlSanitizer;
use DomainException;
use PDO;
use Throwable;

/**
 * Documentos internos de proyecto (pestaña "Docs"), escritos con el editor por bloques.
 *
 * Solo para el equipo (los clientes no los ven: pueden mencionar elementos internos). El endpoint
 * comprueba el acceso al proyecto; aquí se valida y se guarda con bloqueo optimista por `revision`.
 */
final class ProjectDocService
{
    public function __construct(private readonly PDO $db)
    {
    }

    /** @return array<int, array<string, mixed>> */
    public function list(int $projectId): array
    {
        $stmt = $this->db->prepare('
            SELECT d.id, d.title, d.search_text, d.created_by, d.updated_at, u.name AS updated_by_name
            FROM project_docs d LEFT JOIN users u ON u.id = d.updated_by
            WHERE d.project_id = ? ORDER BY d.updated_at DESC
        ');
        $stmt->execute([$projectId]);

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'title' => $row['title'],
            'excerpt' => mb_substr(trim(preg_replace('/\s+/', ' ', (string)$row['search_text']) ?? ''), 0, 160),
            'createdById' => $row['created_by'] !== null ? (int)$row['created_by'] : null,
            'updatedBy' => $row['updated_by_name'],
            'updatedAt' => $row['updated_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @return array<string, mixed> */
    public function get(int $projectId, int $docId): array
    {
        $stmt = $this->db->prepare('
            SELECT d.*, cu.name AS created_by_name, uu.name AS updated_by_name
            FROM project_docs d
            LEFT JOIN users cu ON cu.id = d.created_by
            LEFT JOIN users uu ON uu.id = d.updated_by
            WHERE d.id = ? AND d.project_id = ?
        ');
        $stmt->execute([$docId, $projectId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row === false) {
            throw new ApiException(404, 'doc_not_found', 'Documento no encontrado.');
        }

        return [
            'id' => (int)$row['id'],
            'title' => $row['title'],
            'html' => WikiService::renderContent((string)$row['content'], (string)$row['content_format']),
            'revision' => (int)$row['revision'],
            'createdById' => $row['created_by'] !== null ? (int)$row['created_by'] : null,
            'createdBy' => $row['created_by_name'],
            'updatedBy' => $row['updated_by_name'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    public function create(int $projectId, int $userId, string $title, string $html): int
    {
        [$title, $html] = $this->validate($title, $html);
        $this->db->prepare('
            INSERT INTO project_docs (project_id, title, content, content_format, search_text, created_by, updated_by)
            VALUES (?, ?, ?, \'html\', ?, ?, ?)
        ')->execute([$projectId, $title, $html, HtmlSanitizer::toText($html), $userId, $userId]);

        return (int)$this->db->lastInsertId();
    }

    /** Devuelve la nueva revisión. */
    public function update(int $projectId, int $docId, int $userId, string $title, string $html, int $baseRevision): int
    {
        [$title, $html] = $this->validate($title, $html);
        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare('SELECT revision, title, content FROM project_docs WHERE id = ? AND project_id = ? FOR UPDATE');
            $stmt->execute([$docId, $projectId]);
            $locked = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($locked === false) {
                throw new ApiException(404, 'doc_not_found', 'Documento no encontrado.');
            }
            if ($baseRevision > 0 && (int)$locked['revision'] !== $baseRevision) {
                throw new ApiException(409, 'doc_conflict', 'Otra persona guardó cambios en este documento mientras lo editabas. Copia tu texto, recarga y vuelve a aplicarlo.');
            }
            $changed = $locked['title'] !== $title || (string)$locked['content'] !== $html;
            $this->db->prepare('
                UPDATE project_docs SET title = ?, content = ?, content_format = \'html\', search_text = ?, updated_by = ?, revision = revision + ?
                WHERE id = ?
            ')->execute([$title, $html, HtmlSanitizer::toText($html), $userId, $changed ? 1 : 0, $docId]);
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return (int)$locked['revision'] + ($changed ? 1 : 0);
    }

    public function delete(int $projectId, int $docId): void
    {
        $this->db->prepare('DELETE FROM project_docs WHERE id = ? AND project_id = ?')->execute([$docId, $projectId]);
    }

    public function creatorOf(int $projectId, int $docId): ?int
    {
        $stmt = $this->db->prepare('SELECT created_by FROM project_docs WHERE id = ? AND project_id = ?');
        $stmt->execute([$docId, $projectId]);
        $value = $stmt->fetchColumn();
        if ($value === false) {
            throw new ApiException(404, 'doc_not_found', 'Documento no encontrado.');
        }

        return $value !== null ? (int)$value : null;
    }

    /** @return array{0: string, 1: string} */
    private function validate(string $title, string $html): array
    {
        $title = trim($title);
        if ($title === '' || mb_strlen($title) > 180) {
            throw new DomainException('El título es obligatorio (máximo 180 caracteres).');
        }

        return [$title, HtmlSanitizer::clean($html)];
    }
}
