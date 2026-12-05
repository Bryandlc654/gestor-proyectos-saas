<?php

namespace App\Service;

use App\Support\HtmlSanitizer;
use PDO;

/**
 * Menciones (@) en el editor por bloques: personas, proyectos, tareas, páginas de wiki y CRM.
 *
 * - search(): sugerencias para el menú "@", limitadas a lo que el usuario puede ver.
 * - sync(): al guardar un documento, registra sus menciones (validando que cada elemento sea de la
 *   agencia) y avisa a las personas mencionadas por primera vez en ese documento.
 * - backlinks(): "Mencionado en", filtrado por los documentos que el usuario puede abrir.
 */
final class MentionService
{
    public const KIND_LABELS = [
        'user' => 'Persona',
        'project' => 'Proyecto',
        'task' => 'Tarea',
        'wiki' => 'Wiki',
        'company' => 'Empresa',
        'deal' => 'Negocio',
    ];

    public function __construct(
        private readonly PDO $db,
        private readonly ?NotificationService $notifications = null,
    ) {
    }

    /**
     * @param int[] $visibleProjectIds proyectos que el usuario puede ver
     * @return array<int, array{id: string, kind: string, label: string, hint: string}>
     */
    public function search(int $agencyId, string $role, array $visibleProjectIds, bool $crmAllowed, bool $wikiAllowed, string $term): array
    {
        $term = trim($term);
        $like = '%' . addcslashes($term, '%_\\') . '%';
        $results = [];

        $stmt = $this->db->prepare("SELECT id, name FROM users WHERE agency_id = ? AND role <> 'cliente' AND name LIKE ? ORDER BY name LIMIT 5");
        $stmt->execute([$agencyId, $like]);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $results[] = ['id' => 'user:' . $row['id'], 'kind' => 'user', 'label' => $row['name'], 'hint' => 'Persona'];
        }

        $projectIds = array_values(array_filter(array_map('intval', $visibleProjectIds)));
        if ($projectIds !== []) {
            $in = implode(',', $projectIds);
            $stmt = $this->db->prepare("SELECT id, name FROM projects WHERE id IN ($in) AND agency_id = ? AND archived_at IS NULL AND name LIKE ? ORDER BY updated_at DESC LIMIT 5");
            $stmt->execute([$agencyId, $like]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $results[] = ['id' => 'project:' . $row['id'], 'kind' => 'project', 'label' => $row['name'], 'hint' => 'Proyecto'];
            }
            $stmt = $this->db->prepare("
                SELECT t.id, t.title, t.project_id, p.name AS project_name FROM tasks t
                INNER JOIN projects p ON p.id = t.project_id
                WHERE t.project_id IN ($in) AND p.agency_id = ? AND p.archived_at IS NULL AND t.title LIKE ? AND " . \App\Repository\TaskRepository::clientFilterSql($role) . "
                ORDER BY t.id DESC LIMIT 5
            ");
            $stmt->execute([$agencyId, $like]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $results[] = ['id' => 'task:' . $row['id'] . ':' . $row['project_id'], 'kind' => 'task', 'label' => $row['title'], 'hint' => 'Tarea · ' . $row['project_name']];
            }
        }

        if ($wikiAllowed) {
            $stmt = $this->db->prepare('SELECT id, title FROM wiki_pages WHERE agency_id = ? AND title LIKE ?' . (WikiService::isManager($role) ? '' : " AND visibility = 'team'") . ' ORDER BY updated_at DESC LIMIT 5');
            $stmt->execute([$agencyId, $like]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $results[] = ['id' => 'wiki:' . $row['id'], 'kind' => 'wiki', 'label' => $row['title'], 'hint' => 'Página de la wiki'];
            }
        }

        if ($crmAllowed) {
            $stmt = $this->db->prepare('SELECT id, name FROM crm_companies WHERE agency_id = ? AND name LIKE ? ORDER BY name LIMIT 4');
            $stmt->execute([$agencyId, $like]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $results[] = ['id' => 'company:' . $row['id'], 'kind' => 'company', 'label' => $row['name'], 'hint' => 'Empresa (CRM)'];
            }
            $stmt = $this->db->prepare('SELECT id, title FROM crm_deals WHERE agency_id = ? AND title LIKE ? ORDER BY updated_at DESC LIMIT 4');
            $stmt->execute([$agencyId, $like]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $results[] = ['id' => 'deal:' . $row['id'], 'kind' => 'deal', 'label' => $row['title'], 'hint' => 'Negocio (CRM)'];
            }
        }

        // Primero las coincidencias que empiezan por el texto buscado.
        if ($term !== '') {
            usort($results, static fn(array $a, array $b): int => (int)(mb_stripos($b['label'], $term) === 0) <=> (int)(mb_stripos($a['label'], $term) === 0));
        }

        return array_slice($results, 0, 12);
    }

    /**
     * Guarda las menciones de un documento. Devuelve cuántas personas nuevas se avisaron.
     *
     * @param ?callable(int, string): bool $canSee si la persona (id, rol) puede abrir el documento; si no, no se le avisa
     */
    public function sync(int $agencyId, string $sourceType, int $sourceId, string $html, int $actorId, string $sourceTitle, string $sourceUrl, ?callable $canSee = null): int
    {
        $valid = [];
        foreach (HtmlSanitizer::mentions($html) as $mention) {
            if ($this->belongsToAgency($agencyId, $mention['kind'], $mention['id'])) {
                $valid[$mention['kind'] . ':' . $mention['id']] = $mention;
            }
        }

        $stmt = $this->db->prepare('SELECT target_type, target_id FROM mentions WHERE source_type = ? AND source_id = ?');
        $stmt->execute([$sourceType, $sourceId]);
        $existing = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $existing[$row['target_type'] . ':' . $row['target_id']] = true;
        }

        $removed = array_diff_key($existing, $valid);
        $delete = $this->db->prepare('DELETE FROM mentions WHERE source_type = ? AND source_id = ? AND target_type = ? AND target_id = ?');
        foreach (array_keys($removed) as $key) {
            [$kind, $id] = explode(':', $key);
            $delete->execute([$sourceType, $sourceId, $kind, (int)$id]);
        }

        $insert = $this->db->prepare('INSERT IGNORE INTO mentions (agency_id, source_type, source_id, target_type, target_id, created_by) VALUES (?, ?, ?, ?, ?, ?)');
        $notified = 0;
        foreach (array_diff_key($valid, $existing) as $mention) {
            $insert->execute([$agencyId, $sourceType, $sourceId, $mention['kind'], $mention['id'], $actorId]);
            if ($mention['kind'] === 'user' && $mention['id'] !== $actorId && $this->notifications !== null
                && ($canSee === null || $canSee($mention['id'], $this->userRole($mention['id'])))) {
                $this->notifications->notifyUser(
                    $mention['id'],
                    $agencyId,
                    'mention',
                    'Te mencionaron en "' . mb_substr($sourceTitle, 0, 120) . '"',
                    $this->actorName($actorId) . ' te mencionó en ' . ($sourceType === 'wiki' ? 'la wiki' : 'un documento de proyecto') . '.',
                    $sourceUrl,
                    true
                );
                $notified++;
            }
        }

        return $notified;
    }

    public function clearSource(string $sourceType, int $sourceId): void
    {
        $this->db->prepare('DELETE FROM mentions WHERE source_type = ? AND source_id = ?')->execute([$sourceType, $sourceId]);
    }

    /**
     * Documentos que mencionan un elemento, solo los que el usuario puede abrir.
     *
     * @param int[] $visibleProjectIds
     * @return array<int, array{type: string, id: int, title: string, url: string, context: string, updatedAt: string}>
     */
    public function backlinks(int $agencyId, string $targetType, int $targetId, string $role, array $visibleProjectIds, bool $wikiAllowed): array
    {
        if (!isset(self::KIND_LABELS[$targetType]) || $role === 'cliente') {
            return [];
        }
        $items = [];
        if ($wikiAllowed) {
            $stmt = $this->db->prepare("
                SELECT w.id, w.title, w.updated_at FROM mentions m
                INNER JOIN wiki_pages w ON w.id = m.source_id AND w.agency_id = m.agency_id
                WHERE m.agency_id = ? AND m.source_type = 'wiki' AND m.target_type = ? AND m.target_id = ?" .
                (WikiService::isManager($role) ? '' : " AND w.visibility = 'team'") . '
                ORDER BY w.updated_at DESC LIMIT 50
            ');
            $stmt->execute([$agencyId, $targetType, $targetId]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $items[] = ['type' => 'wiki', 'id' => (int)$row['id'], 'title' => $row['title'], 'url' => '/wiki/' . $row['id'], 'context' => 'Wiki', 'updatedAt' => $row['updated_at']];
            }
        }
        $projectIds = array_values(array_filter(array_map('intval', $visibleProjectIds)));
        if ($projectIds !== []) {
            $in = implode(',', $projectIds);
            $stmt = $this->db->prepare("
                SELECT d.id, d.title, d.updated_at, p.id AS project_id, p.name AS project_name FROM mentions m
                INNER JOIN project_docs d ON d.id = m.source_id
                INNER JOIN projects p ON p.id = d.project_id AND p.agency_id = m.agency_id
                WHERE m.agency_id = ? AND m.source_type = 'doc' AND m.target_type = ? AND m.target_id = ? AND p.id IN ($in)
                ORDER BY d.updated_at DESC LIMIT 50
            ");
            $stmt->execute([$agencyId, $targetType, $targetId]);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $items[] = ['type' => 'doc', 'id' => (int)$row['id'], 'title' => $row['title'], 'url' => '/projects/' . $row['project_id'] . '?tab=docs&doc=' . $row['id'], 'context' => 'Docs · ' . $row['project_name'], 'updatedAt' => $row['updated_at']];
            }
        }
        usort($items, static fn(array $a, array $b): int => strcmp($b['updatedAt'], $a['updatedAt']));

        return $items;
    }

    private function belongsToAgency(int $agencyId, string $kind, int $id): bool
    {
        $sql = match ($kind) {
            'user' => 'SELECT 1 FROM users WHERE id = ? AND agency_id = ?',
            'project' => 'SELECT 1 FROM projects WHERE id = ? AND agency_id = ?',
            'task' => 'SELECT 1 FROM tasks t INNER JOIN projects p ON p.id = t.project_id WHERE t.id = ? AND p.agency_id = ?',
            'wiki' => 'SELECT 1 FROM wiki_pages WHERE id = ? AND agency_id = ?',
            'company' => 'SELECT 1 FROM crm_companies WHERE id = ? AND agency_id = ?',
            'deal' => 'SELECT 1 FROM crm_deals WHERE id = ? AND agency_id = ?',
            default => null,
        };
        if ($sql === null) {
            return false;
        }
        $stmt = $this->db->prepare($sql);
        $stmt->execute([$id, $agencyId]);

        return (bool)$stmt->fetchColumn();
    }

    private function userRole(int $userId): string
    {
        $stmt = $this->db->prepare('SELECT role FROM users WHERE id = ?');
        $stmt->execute([$userId]);

        return (string)($stmt->fetchColumn() ?: 'cliente');
    }

    private function actorName(int $userId): string
    {
        $stmt = $this->db->prepare('SELECT name FROM users WHERE id = ?');
        $stmt->execute([$userId]);

        return (string)($stmt->fetchColumn() ?: 'Alguien');
    }
}
