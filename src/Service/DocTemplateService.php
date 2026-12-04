<?php

namespace App\Service;

use App\Support\ApiException;
use App\Support\HtmlSanitizer;
use DomainException;
use PDO;

/**
 * Plantillas de página para la wiki y los documentos de proyecto.
 *
 * - Predeterminadas (en el código, clave "builtin:…") y propias de la agencia (tabla doc_templates).
 * - Variables que se rellenan al usarla: {{fecha}}, {{proyecto}}, {{cliente}}, {{autor}}, {{agencia}}.
 *   Los valores se escapan antes de insertarlos y el resultado se vuelve a sanear.
 */
final class DocTemplateService
{
    public const VARIABLES = ['fecha', 'proyecto', 'cliente', 'autor', 'agencia'];

    public function __construct(private readonly PDO $db)
    {
    }

    /** @return array<int, array{key: string, name: string, description: string, scope: string, custom: bool, title: string}> */
    public function list(int $agencyId, string $scope): array
    {
        $items = [];
        foreach (self::builtins() as $key => $template) {
            if ($scope === 'all' || $template['scope'] === 'both' || $template['scope'] === $scope) {
                $items[] = ['key' => 'builtin:' . $key, 'name' => $template['name'], 'description' => $template['description'], 'scope' => $template['scope'], 'custom' => false, 'title' => $template['title']];
            }
        }
        $sql = 'SELECT id, name, description, scope FROM doc_templates WHERE agency_id = ?';
        $params = [$agencyId];
        if ($scope !== 'all') {
            $sql .= " AND scope IN ('both', ?)";
            $params[] = $scope;
        }
        $stmt = $this->db->prepare($sql . ' ORDER BY name');
        $stmt->execute($params);
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $items[] = ['key' => 'custom:' . $row['id'], 'name' => $row['name'], 'description' => (string)$row['description'], 'scope' => $row['scope'], 'custom' => true, 'title' => $row['name']];
        }

        return $items;
    }

    /**
     * Contenido de una plantilla con las variables rellenadas.
     *
     * @param array<string, string> $vars
     * @return array{title: string, html: string}
     */
    public function render(int $agencyId, string $key, array $vars): array
    {
        if (str_starts_with($key, 'builtin:')) {
            $template = self::builtins()[substr($key, 8)] ?? null;
            if ($template === null) {
                throw new ApiException(404, 'template_not_found', 'Plantilla no encontrada.');
            }
            $title = $template['title'];
            $html = $template['html'];
        } elseif (preg_match('/^custom:(\d+)$/', $key, $m)) {
            $stmt = $this->db->prepare('SELECT name, content FROM doc_templates WHERE id = ? AND agency_id = ?');
            $stmt->execute([(int)$m[1], $agencyId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row === false) {
                throw new ApiException(404, 'template_not_found', 'Plantilla no encontrada.');
            }
            $title = $row['name'];
            $html = $row['content'];
        } else {
            throw new ApiException(404, 'template_not_found', 'Plantilla no encontrada.');
        }

        return ['title' => self::fill($title, $vars, false), 'html' => HtmlSanitizer::clean(self::fill($html, $vars, true))];
    }

    public function save(int $agencyId, int $userId, string $name, string $description, string $scope, string $html): int
    {
        $name = trim($name);
        $description = trim($description);
        if ($name === '' || mb_strlen($name) > 120) {
            throw new DomainException('El nombre de la plantilla es obligatorio (máximo 120 caracteres).');
        }
        if (mb_strlen($description) > 255) {
            throw new DomainException('La descripción no debe superar los 255 caracteres.');
        }
        if (!in_array($scope, ['wiki', 'doc', 'both'], true)) {
            $scope = 'both';
        }
        $html = HtmlSanitizer::clean($html);
        if ($html === '') {
            throw new DomainException('La plantilla no tiene contenido.');
        }
        $stmt = $this->db->prepare('SELECT COUNT(*) FROM doc_templates WHERE agency_id = ?');
        $stmt->execute([$agencyId]);
        if ((int)$stmt->fetchColumn() >= 100) {
            throw new DomainException('Tu agencia alcanzó el máximo de 100 plantillas.');
        }
        $this->db->prepare('INSERT INTO doc_templates (agency_id, name, description, scope, content, created_by) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$agencyId, $name, $description !== '' ? $description : null, $scope, $html, $userId]);

        return (int)$this->db->lastInsertId();
    }

    public function delete(int $agencyId, int $templateId): void
    {
        $stmt = $this->db->prepare('DELETE FROM doc_templates WHERE id = ? AND agency_id = ?');
        $stmt->execute([$templateId, $agencyId]);
        if ($stmt->rowCount() === 0) {
            throw new ApiException(404, 'template_not_found', 'Plantilla no encontrada.');
        }
    }

    /** @param array<string, string> $vars */
    public static function fill(string $text, array $vars, bool $html): string
    {
        return preg_replace_callback('/\{\{\s*([a-z]+)\s*\}\}/i', static function (array $m) use ($vars, $html): string {
            $name = strtolower($m[1]);
            if (!in_array($name, self::VARIABLES, true)) {
                return $m[0];
            }
            $value = trim((string)($vars[$name] ?? '')) ?: '—';
            return $html ? htmlspecialchars($value, ENT_QUOTES | ENT_HTML5, 'UTF-8') : $value;
        }, $text) ?? $text;
    }

    /** @return array<string, array{name: string, description: string, scope: string, title: string, html: string}> */
    public static function builtins(): array
    {
        $task = static fn(string $text): string => '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>' . $text . '</p></div></li>';

        return [
            'acta' => [
                'name' => 'Acta de reunión',
                'description' => 'Asistentes, puntos tratados, acuerdos y próximos pasos.',
                'scope' => 'both',
                'title' => 'Reunión {{fecha}} · {{proyecto}}',
                'html' => '<h2>Datos</h2><p><strong>Fecha:</strong> {{fecha}}<br><strong>Proyecto:</strong> {{proyecto}}<br><strong>Cliente:</strong> {{cliente}}<br><strong>Redacta:</strong> {{autor}}</p>'
                    . '<h2>Asistentes</h2><ul><li><p></p></li></ul>'
                    . '<h2>Puntos tratados</h2><ol><li><p></p></li></ol>'
                    . '<h2>Acuerdos</h2><ul><li><p></p></li></ul>'
                    . '<h2>Próximos pasos</h2><ul data-type="taskList">' . $task('Responsable — tarea — fecha') . '</ul>',
            ],
            'brief-interno' => [
                'name' => 'Brief interno',
                'description' => 'Contexto, objetivos, público, entregables y plazos del proyecto.',
                'scope' => 'doc',
                'title' => 'Brief · {{proyecto}}',
                'html' => '<p><strong>Cliente:</strong> {{cliente}} · <strong>Fecha:</strong> {{fecha}}</p>'
                    . '<h2>Contexto</h2><p>¿Qué está pasando y por qué el cliente nos busca?</p>'
                    . '<h2>Objetivos</h2><ul><li><p>Objetivo medible 1</p></li></ul>'
                    . '<h2>Público objetivo</h2><p></p>'
                    . '<h2>Mensaje clave y tono</h2><p></p>'
                    . '<h2>Entregables</h2><ul data-type="taskList">' . $task('Entregable 1') . '</ul>'
                    . '<h2>Plazos y presupuesto</h2><table><tbody><tr><th><p>Hito</p></th><th><p>Fecha</p></th></tr><tr><td><p></p></td><td><p></p></td></tr></tbody></table>'
                    . '<h2>Referencias</h2><p></p>',
            ],
            'informe-mensual' => [
                'name' => 'Informe mensual al cliente',
                'description' => 'Resumen del mes, resultados, trabajo realizado y plan del siguiente mes.',
                'scope' => 'doc',
                'title' => 'Informe {{fecha}} · {{cliente}}',
                'html' => '<p><strong>Proyecto:</strong> {{proyecto}} · <strong>Preparado por:</strong> {{autor}}</p>'
                    . '<h2>Resumen</h2><blockquote><p>Lo más importante del mes en 2-3 frases.</p></blockquote>'
                    . '<h2>Resultados</h2><table><tbody><tr><th><p>Indicador</p></th><th><p>Mes anterior</p></th><th><p>Este mes</p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>'
                    . '<h2>Trabajo realizado</h2><ul><li><p></p></li></ul>'
                    . '<h2>Plan del próximo mes</h2><ul data-type="taskList">' . $task('') . '</ul>',
            ],
            'checklist-lanzamiento' => [
                'name' => 'Checklist de lanzamiento',
                'description' => 'Comprobaciones antes de publicar un sitio o campaña.',
                'scope' => 'both',
                'title' => 'Lanzamiento · {{proyecto}}',
                'html' => '<p>Responsable: {{autor}} · Fecha prevista: {{fecha}}</p>'
                    . '<h2>Contenido</h2><ul data-type="taskList">' . $task('Textos revisados (ortografía y tono)') . $task('Imágenes optimizadas y con texto alternativo') . $task('Enlaces comprobados') . '</ul>'
                    . '<h2>Técnico</h2><ul data-type="taskList">' . $task('Formularios probados') . $task('Analítica y píxeles instalados') . $task('Prueba en móvil y escritorio') . $task('Copia de seguridad hecha') . '</ul>'
                    . '<h2>Cliente</h2><ul data-type="taskList">' . $task('Aprobación final registrada') . $task('Accesos entregados') . '</ul>',
            ],
            'proceso' => [
                'name' => 'Proceso (SOP)',
                'description' => 'Procedimiento paso a paso: objetivo, responsables, pasos y errores comunes.',
                'scope' => 'wiki',
                'title' => 'Proceso: ',
                'html' => '<blockquote><p>Última revisión: {{fecha}} por {{autor}}</p></blockquote>'
                    . '<h2>Objetivo</h2><p>¿Para qué sirve este proceso y cuándo se usa?</p>'
                    . '<h2>Responsables</h2><ul><li><p></p></li></ul>'
                    . '<h2>Pasos</h2><ol><li><p></p></li><li><p></p></li><li><p></p></li></ol>'
                    . '<h2>Errores comunes</h2><ul><li><p></p></li></ul>'
                    . '<h2>Herramientas y accesos</h2><p>Los accesos están en la Bóveda.</p>',
            ],
        ];
    }
}
