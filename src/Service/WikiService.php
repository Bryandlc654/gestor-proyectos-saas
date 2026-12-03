<?php

namespace App\Service;

use App\Support\ApiException;
use App\Support\HtmlSanitizer;
use App\Support\Markdown;
use DomainException;
use PDO;
use Throwable;

/**
 * Wiki interna de la agencia.
 *
 * - Páginas en árbol (padre/hijo), con orden y fijado.
 * - Contenido en Markdown, renderizado en el servidor con App\Support\Markdown (escapa todo el HTML).
 * - Cada guardado incrementa `revision` y archiva la versión anterior en wiki_revisions (se conservan
 *   las últimas MAX_REVISIONS por página). Guardar con una revisión desactualizada falla con 409:
 *   así dos personas editando a la vez no se pisan.
 * - Visibilidad: todo el equipo o solo administradores/PM. Los clientes nunca acceden (lo controla el endpoint).
 */
final class WikiService
{
    public const MAX_REVISIONS = 50;
    public const MAX_DEPTH = 4;

    public function __construct(private readonly PDO $db)
    {
    }

    public static function isManager(string $role): bool
    {
        return in_array($role, ['admin', 'project_manager'], true);
    }

    /** Árbol de páginas visibles (sin contenido). @return array<int, array<string, mixed>> */
    public function tree(int $agencyId, string $role): array
    {
        $stmt = $this->db->prepare('
            SELECT id, parent_id, title, visibility, pinned, sort_order, updated_at
            FROM wiki_pages WHERE agency_id = ?' . (self::isManager($role) ? '' : " AND visibility = 'team'") . '
            ORDER BY pinned DESC, sort_order, title
        ');
        $stmt->execute([$agencyId]);

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'parentId' => $row['parent_id'] !== null ? (int)$row['parent_id'] : null,
            'title' => $row['title'],
            'visibility' => $row['visibility'],
            'pinned' => (bool)$row['pinned'],
            'updatedAt' => $row['updated_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @return array<int, array<string, mixed>> */
    public function search(int $agencyId, string $role, string $term): array
    {
        $term = trim($term);
        if (mb_strlen($term) < 2) {
            return [];
        }
        $like = '%' . addcslashes($term, '%_\\') . '%';
        $stmt = $this->db->prepare('
            SELECT id, title, COALESCE(search_text, content) AS content FROM wiki_pages
            WHERE agency_id = ? AND (title LIKE ? OR COALESCE(search_text, content) LIKE ?)' . (self::isManager($role) ? '' : " AND visibility = 'team'") . '
            ORDER BY (title LIKE ?) DESC, updated_at DESC LIMIT 30
        ');
        $stmt->execute([$agencyId, $like, $like, $like]);

        return array_map(static function (array $row) use ($term): array {
            $content = (string)$row['content'];
            $pos = mb_stripos($content, $term);
            $snippet = $pos === false ? mb_substr($content, 0, 140) : mb_substr($content, max(0, $pos - 60), 160);
            return ['id' => (int)$row['id'], 'title' => $row['title'], 'snippet' => trim(preg_replace('/\s+/', ' ', $snippet) ?? '')];
        }, $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @return array<string, mixed> */
    public function page(int $agencyId, int $pageId, string $role): array
    {
        $stmt = $this->db->prepare('
            SELECT w.*, cu.name AS created_by_name, uu.name AS updated_by_name
            FROM wiki_pages w
            LEFT JOIN users cu ON cu.id = w.created_by
            LEFT JOIN users uu ON uu.id = w.updated_by
            WHERE w.id = ? AND w.agency_id = ?
        ');
        $stmt->execute([$pageId, $agencyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row === false || ($row['visibility'] === 'managers' && !self::isManager($role))) {
            throw new ApiException(404, 'wiki_not_found', 'Página no encontrada.');
        }

        return [
            'id' => (int)$row['id'],
            'parentId' => $row['parent_id'] !== null ? (int)$row['parent_id'] : null,
            'title' => $row['title'],
            'content' => (string)$row['content'],
            'format' => $row['content_format'],
            'html' => self::renderContent((string)$row['content'], (string)$row['content_format']),
            'visibility' => $row['visibility'],
            'pinned' => (bool)$row['pinned'],
            'revision' => (int)$row['revision'],
            'createdById' => $row['created_by'] !== null ? (int)$row['created_by'] : null,
            'createdBy' => $row['created_by_name'],
            'updatedBy' => $row['updated_by_name'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    /** @param array<string, mixed> $input */
    public function create(int $agencyId, int $userId, string $role, array $input): int
    {
        [$title, $content, $visibility, $parentId, $format] = $this->validate($agencyId, $role, $input, null);
        $stmt = $this->db->prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wiki_pages WHERE agency_id = ? AND parent_id <=> ?');
        $stmt->execute([$agencyId, $parentId]);
        $this->db->prepare('
            INSERT INTO wiki_pages (agency_id, parent_id, title, content, content_format, search_text, visibility, sort_order, created_by, updated_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ')->execute([$agencyId, $parentId, $title, $content, $format, self::searchText($content, $format), $visibility, (int)$stmt->fetchColumn(), $userId, $userId]);

        return (int)$this->db->lastInsertId();
    }

    /** @param array<string, mixed> $input */
    public function update(int $agencyId, int $pageId, int $userId, string $role, array $input): int
    {
        $current = $this->page($agencyId, $pageId, $role);
        [$title, $content, $visibility, $parentId, $format] = $this->validate($agencyId, $role, $input, $pageId);
        if (!self::isManager($role) && $visibility !== $current['visibility']) {
            $visibility = $current['visibility'];
        }

        $baseRevision = (int)($input['revision'] ?? 0);
        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare('SELECT revision, title, content, content_format, updated_by FROM wiki_pages WHERE id = ? FOR UPDATE');
            $stmt->execute([$pageId]);
            $locked = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($baseRevision > 0 && (int)$locked['revision'] !== $baseRevision) {
                throw new ApiException(409, 'wiki_conflict', 'Otra persona guardó cambios en esta página mientras la editabas. Copia tu texto, recarga y vuelve a aplicarlo.');
            }
            $changed = $locked['title'] !== $title || (string)$locked['content'] !== $content || $locked['content_format'] !== $format;
            if ($changed) {
                $this->db->prepare('INSERT INTO wiki_revisions (page_id, revision, title, content, content_format, edited_by) VALUES (?, ?, ?, ?, ?, ?)')
                    ->execute([$pageId, (int)$locked['revision'], $locked['title'], $locked['content'], $locked['content_format'], $locked['updated_by']]);
            }
            $this->db->prepare('
                UPDATE wiki_pages SET title = ?, content = ?, content_format = ?, search_text = ?, visibility = ?, parent_id = ?, updated_by = ?, revision = revision + ?
                WHERE id = ? AND agency_id = ?
            ')->execute([$title, $content, $format, self::searchText($content, $format), $visibility, $parentId, $userId, $changed ? 1 : 0, $pageId, $agencyId]);
            if ($changed) {
                $this->pruneRevisions($pageId);
            }
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return (int)$locked['revision'] + ($changed ? 1 : 0);
    }

    public function setPinned(int $agencyId, int $pageId, string $role, bool $pinned): void
    {
        $this->requireManager($role);
        $this->page($agencyId, $pageId, $role);
        $this->db->prepare('UPDATE wiki_pages SET pinned = ? WHERE id = ? AND agency_id = ?')->execute([$pinned ? 1 : 0, $pageId, $agencyId]);
    }

    /** Mueve la página una posición arriba/abajo entre sus hermanas. */
    public function move(int $agencyId, int $pageId, string $role, string $direction): void
    {
        $this->requireManager($role);
        $page = $this->page($agencyId, $pageId, $role);
        $stmt = $this->db->prepare('SELECT id FROM wiki_pages WHERE agency_id = ? AND parent_id <=> ? ORDER BY pinned DESC, sort_order, title');
        $stmt->execute([$agencyId, $page['parentId']]);
        $ids = array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
        $index = array_search($pageId, $ids, true);
        $target = $direction === 'up' ? $index - 1 : $index + 1;
        if ($index === false || $target < 0 || $target >= count($ids)) {
            return;
        }
        [$ids[$index], $ids[$target]] = [$ids[$target], $ids[$index]];
        $update = $this->db->prepare('UPDATE wiki_pages SET sort_order = ? WHERE id = ?');
        foreach ($ids as $order => $id) {
            $update->execute([$order + 1, $id]);
        }
    }

    /** Elimina la página; sus subpáginas suben al nivel del padre. */
    public function delete(int $agencyId, int $pageId, int $userId, string $role): void
    {
        $page = $this->page($agencyId, $pageId, $role);
        $stmt = $this->db->prepare('SELECT created_by FROM wiki_pages WHERE id = ?');
        $stmt->execute([$pageId]);
        if (!self::isManager($role) && (int)$stmt->fetchColumn() !== $userId) {
            throw new ApiException(403, 'wiki_forbidden', 'Solo quien creó la página o un administrador/PM puede eliminarla.');
        }
        $this->db->beginTransaction();
        try {
            $this->db->prepare('UPDATE wiki_pages SET parent_id = ? WHERE parent_id = ? AND agency_id = ?')->execute([$page['parentId'], $pageId, $agencyId]);
            $this->db->prepare('DELETE FROM wiki_pages WHERE id = ? AND agency_id = ?')->execute([$pageId, $agencyId]);
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /** @return array<int, array<string, mixed>> */
    public function revisions(int $agencyId, int $pageId, string $role): array
    {
        $this->page($agencyId, $pageId, $role);
        $stmt = $this->db->prepare('
            SELECT r.id, r.revision, r.title, r.content, r.content_format, r.created_at, u.name AS user_name
            FROM wiki_revisions r LEFT JOIN users u ON u.id = r.edited_by
            WHERE r.page_id = ? ORDER BY r.revision DESC
        ');
        $stmt->execute([$pageId]);

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'revision' => (int)$row['revision'],
            'title' => $row['title'],
            'html' => self::renderContent((string)$row['content'], (string)$row['content_format']),
            'user' => $row['user_name'],
            'createdAt' => $row['created_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function restore(int $agencyId, int $pageId, int $revisionId, int $userId, string $role): void
    {
        $page = $this->page($agencyId, $pageId, $role);
        $stmt = $this->db->prepare('SELECT title, content, content_format FROM wiki_revisions WHERE id = ? AND page_id = ?');
        $stmt->execute([$revisionId, $pageId]);
        $revision = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($revision === false) {
            throw new ApiException(404, 'wiki_revision_not_found', 'Revisión no encontrada.');
        }
        $this->update($agencyId, $pageId, $userId, $role, [
            'title' => $revision['title'],
            'content' => $revision['content'],
            'format' => $revision['content_format'],
            'visibility' => $page['visibility'],
            'parent_id' => $page['parentId'] ?? 0,
            'revision' => $page['revision'],
        ]);
    }

    public function preview(string $markdown): string
    {
        return Markdown::render(mb_substr($markdown, 0, 500000));
    }

    /** HTML seguro para mostrar: el HTML ya se guardó saneado; el Markdown antiguo se renderiza escapado. */
    public static function renderContent(string $content, string $format): string
    {
        return $format === 'html' ? $content : Markdown::render($content);
    }

    /** Markdown de ejemplo → HTML del editor (las líneas "- [ ]" pasan a ser listas de tareas). */
    private static function seedHtml(string $markdown): string
    {
        $html = Markdown::render($markdown);
        if (!str_contains($html, '<li>[ ] ')) {
            return $html;
        }
        $html = preg_replace('~<li>\[ \] (.*?)</li>~s', '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>$1</p></div></li>', $html) ?? $html;

        return str_replace('<ul>', '<ul data-type="taskList">', $html);
    }

    public static function searchText(string $content, string $format): string
    {
        return $format === 'html' ? HtmlSanitizer::toText($content) : $content;
    }

    /** Crea páginas de ejemplo si la wiki está vacía. Devuelve cuántas creó. */
    public function seedTemplates(int $agencyId, int $userId, string $role): int
    {
        $this->requireManager($role);
        $stmt = $this->db->prepare('SELECT COUNT(*) FROM wiki_pages WHERE agency_id = ?');
        $stmt->execute([$agencyId]);
        if ((int)$stmt->fetchColumn() > 0) {
            return 0;
        }
        $created = 0;
        foreach (self::templates() as $template) {
            $parent = $this->create($agencyId, $userId, $role, ['title' => $template['title'], 'content' => self::seedHtml($template['content']), 'format' => 'html']);
            $created++;
            foreach ($template['children'] ?? [] as $child) {
                $this->create($agencyId, $userId, $role, ['title' => $child['title'], 'content' => self::seedHtml($child['content']), 'format' => 'html', 'parent_id' => $parent]);
                $created++;
            }
        }

        return $created;
    }

    // ---------------------------------------------------------------------------------------------

    /** @return array{0: string, 1: string, 2: string, 3: ?int, 4: string} */
    private function validate(int $agencyId, string $role, array $input, ?int $pageId): array
    {
        $title = trim((string)($input['title'] ?? ''));
        // El editor envía HTML (se sanea siempre); "markdown" solo se conserva al restaurar versiones antiguas.
        $format = ($input['format'] ?? 'html') === 'markdown' ? 'markdown' : 'html';
        $content = str_replace("\r\n", "\n", (string)($input['content'] ?? ''));
        if ($format === 'html') {
            $content = HtmlSanitizer::clean($content);
        }
        $visibility = (string)($input['visibility'] ?? 'team');
        $parentId = (int)($input['parent_id'] ?? 0);

        if ($title === '' || mb_strlen($title) > 180) {
            throw new DomainException('El título es obligatorio (máximo 180 caracteres).');
        }
        if ($format === 'markdown' && strlen($content) > 500000) {
            throw new DomainException('La página es demasiado larga (máximo ~500 KB de texto).');
        }
        if (!in_array($visibility, ['team', 'managers'], true) || ($visibility === 'managers' && !self::isManager($role))) {
            $visibility = 'team';
        }

        if ($parentId > 0) {
            // El padre debe existir en la agencia, no puede ser la propia página ni una de sus descendientes.
            $depth = 1;
            $cursor = $parentId;
            while ($cursor !== null) {
                if ($pageId !== null && $cursor === $pageId) {
                    throw new DomainException('Una página no puede estar dentro de sí misma.');
                }
                $stmt = $this->db->prepare('SELECT parent_id FROM wiki_pages WHERE id = ? AND agency_id = ?');
                $stmt->execute([$cursor, $agencyId]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($row === false) {
                    throw new DomainException('La página superior no existe.');
                }
                $cursor = $row['parent_id'] !== null ? (int)$row['parent_id'] : null;
                if (++$depth > self::MAX_DEPTH) {
                    throw new DomainException('La wiki admite como máximo ' . self::MAX_DEPTH . ' niveles de páginas.');
                }
            }
        }

        return [$title, $content, $visibility, $parentId > 0 ? $parentId : null, $format];
    }

    private function pruneRevisions(int $pageId): void
    {
        $stmt = $this->db->prepare('SELECT id FROM wiki_revisions WHERE page_id = ? ORDER BY revision DESC LIMIT 1 OFFSET ' . (self::MAX_REVISIONS - 1));
        $stmt->execute([$pageId]);
        $cutoff = $stmt->fetchColumn();
        if ($cutoff !== false) {
            $this->db->prepare('DELETE FROM wiki_revisions WHERE page_id = ? AND id < ?')->execute([$pageId, (int)$cutoff]);
        }
    }

    private function requireManager(string $role): void
    {
        if (!self::isManager($role)) {
            throw new ApiException(403, 'wiki_forbidden', 'Solo administradores y project managers pueden hacer esto.');
        }
    }

    /** @return array<int, array{title: string, content: string, children?: array<int, array{title: string, content: string}>}> */
    private static function templates(): array
    {
        return [
            [
                'title' => 'Bienvenida al equipo',
                'content' => "# Bienvenida\n\nEsta wiki reúne cómo trabajamos: procesos, guías y plantillas.\n\n## Primeros pasos\n- Lee **Onboarding de clientes** y **Checklist de entrega**.\n- Pide acceso a las herramientas en la *Bóveda de accesos*.\n- Pregunta en el canal del equipo cualquier duda.\n\n## Cómo editar esta wiki\nEscribe en Markdown: `#` para títulos, `-` para listas, `**negrita**` y enlaces como [Vértice](https://verticeplatform.com).",
            ],
            [
                'title' => 'Procesos',
                'content' => "# Procesos\n\nCómo llevamos un cliente desde la venta hasta la entrega.",
                'children' => [
                    ['title' => 'Onboarding de clientes', 'content' => "# Onboarding de clientes\n\n1. Enviar el formulario de brief y revisar las respuestas.\n2. Reunión de inicio: objetivos, alcance, plazos y responsables.\n3. Crear el proyecto en Vértice desde la plantilla adecuada.\n4. Guardar los accesos del cliente en la Bóveda.\n5. Compartir el cronograma y la primera fecha de entrega."],
                    ['title' => 'Checklist de entrega', 'content' => "# Checklist de entrega\n\n- [ ] Revisión interna hecha por otra persona del equipo\n- [ ] Ortografía y enlaces comprobados\n- [ ] Enviado al cliente desde **Aprobaciones** del proyecto\n- [ ] Aprobación del cliente registrada\n- [ ] Archivos finales subidos al proyecto"],
                ],
            ],
            [
                'title' => 'Guía de marca de la agencia',
                'content' => "# Guía de marca\n\n## Tono de voz\nCercano, claro y sin tecnicismos.\n\n## Colores y tipografías\nAñade aquí la paleta, tipografías y enlaces a los recursos.",
            ],
        ];
    }
}
