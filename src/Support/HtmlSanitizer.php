<?php

namespace App\Support;

use DOMDocument;
use DOMElement;
use DOMNode;

/**
 * Saneador de HTML por lista blanca para el contenido del editor por bloques (Tiptap).
 *
 * - Solo se conservan las etiquetas y atributos que genera el editor; el resto de etiquetas se
 *   "desenvuelven" (se conserva su texto) y las peligrosas (script, style, iframe…) se eliminan enteras.
 * - Los enlaces solo admiten http, https, mailto o rutas internas /app/…; siempre se abren con rel seguro.
 * - Las menciones son <span data-type="mention" data-id="tipo:id" data-label="…">.
 * - No se permiten estilos, clases arbitrarias ni manejadores de eventos.
 */
final class HtmlSanitizer
{
    public const MAX_BYTES = 1_000_000;

    /** etiqueta => atributos permitidos */
    private const ALLOWED = [
        'p' => [], 'br' => [], 'hr' => [],
        'h1' => [], 'h2' => [], 'h3' => [],
        'strong' => [], 'b' => [], 'em' => [], 'i' => [], 'u' => [], 's' => [], 'mark' => [],
        'code' => ['class'], 'pre' => [], 'blockquote' => [],
        'ul' => ['data-type'], 'ol' => ['start'], 'li' => ['data-type', 'data-checked'],
        'label' => [], 'input' => ['type', 'checked'], 'div' => [],
        'a' => ['href'],
        'span' => ['data-type', 'data-id', 'data-label'],
        'table' => [], 'thead' => [], 'tbody' => [], 'tr' => [], 'th' => ['colspan', 'rowspan'], 'td' => ['colspan', 'rowspan'],
        'colgroup' => [], 'col' => [],
    ];

    /** Se eliminan con todo su contenido. */
    private const DROP = ['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'head', 'title', 'meta', 'link', 'form', 'textarea', 'select', 'button'];

    public const MENTION_KINDS = ['user', 'project', 'task', 'wiki', 'company', 'deal'];

    public static function clean(string $html): string
    {
        if (strlen($html) > self::MAX_BYTES) {
            throw new \DomainException('El documento es demasiado largo (máximo ~1 MB).');
        }
        if (trim($html) === '') {
            return '';
        }

        $doc = new DOMDocument('1.0', 'UTF-8');
        $previous = libxml_use_internal_errors(true);
        $doc->loadHTML('<?xml encoding="UTF-8"><body><div id="__root">' . $html . '</div></body>', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $root = $doc->getElementById('__root');
        if ($root === null) {
            return '';
        }
        self::cleanChildren($root);

        $out = '';
        foreach ($root->childNodes as $child) {
            $out .= $doc->saveHTML($child);
        }

        return trim($out);
    }

    /** Texto plano para búsquedas y fragmentos. */
    public static function toText(string $html): string
    {
        $html = preg_replace('~<(br|/p|/h[1-6]|/li|/tr|/blockquote|/pre)\b[^>]*>~i', "$0\n", $html) ?? $html;
        $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');

        return trim(preg_replace("/[ \t]+/", ' ', preg_replace("/\n{3,}/", "\n\n", $text) ?? $text) ?? $text);
    }

    /**
     * Menciones presentes en un HTML ya saneado.
     *
     * @return array<int, array{kind: string, id: int, label: string}>
     */
    public static function mentions(string $html): array
    {
        if ($html === '' || !str_contains($html, 'data-type="mention"')) {
            return [];
        }
        $doc = new DOMDocument('1.0', 'UTF-8');
        $previous = libxml_use_internal_errors(true);
        $doc->loadHTML('<?xml encoding="UTF-8"><body>' . $html . '</body>', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $found = [];
        foreach ($doc->getElementsByTagName('span') as $span) {
            if ($span->getAttribute('data-type') !== 'mention') {
                continue;
            }
            $parsed = self::parseMentionId($span->getAttribute('data-id'));
            if ($parsed !== null) {
                $found[$parsed['kind'] . ':' . $parsed['id']] = $parsed + ['label' => $span->getAttribute('data-label')];
            }
        }

        return array_values($found);
    }

    /** "task:12:5" → kind task, id 12 (el tercer segmento es el proyecto, solo para el enlace). */
    public static function parseMentionId(string $value): ?array
    {
        if (!preg_match('/^([a-z]+):(\d{1,10})(?::(\d{1,10}))?$/', $value, $m) || !in_array($m[1], self::MENTION_KINDS, true)) {
            return null;
        }

        return ['kind' => $m[1], 'id' => (int)$m[2]];
    }

    private static function cleanChildren(DOMNode $node): void
    {
        // Copia: la lista cambia mientras se recorre.
        $children = [];
        foreach ($node->childNodes as $child) {
            $children[] = $child;
        }
        foreach ($children as $child) {
            if ($child->nodeType === XML_TEXT_NODE) {
                continue;
            }
            if (!$child instanceof DOMElement) {
                $node->removeChild($child); // comentarios, CDATA, instrucciones de proceso
                continue;
            }
            $tag = strtolower($child->tagName);
            if (in_array($tag, self::DROP, true)) {
                $node->removeChild($child);
                continue;
            }
            if (!array_key_exists($tag, self::ALLOWED)) {
                // Desenvolver: se conservan los hijos (ya saneados) en su lugar.
                self::cleanChildren($child);
                while ($child->firstChild !== null) {
                    $node->insertBefore($child->firstChild, $child);
                }
                $node->removeChild($child);
                continue;
            }
            self::cleanAttributes($child, $tag);
            if ($child->parentNode === null) {
                continue; // cleanAttributes pudo descartarlo
            }
            self::cleanChildren($child);
        }
    }

    private static function cleanAttributes(DOMElement $el, string $tag): void
    {
        $allowed = self::ALLOWED[$tag];
        $attributes = [];
        foreach ($el->attributes as $attr) {
            $attributes[$attr->name] = $attr->value;
        }
        foreach (array_keys($attributes) as $name) {
            $el->removeAttribute($name);
        }

        foreach ($attributes as $name => $value) {
            $name = strtolower($name);
            if (!in_array($name, $allowed, true)) {
                continue;
            }
            $value = (string)$value;
            $ok = match ($tag . '.' . $name) {
                'a.href' => self::safeHref($value),
                'code.class' => (bool)preg_match('/^language-[a-z0-9+#-]{1,30}$/i', $value),
                'ul.data-type' => $value === 'taskList',
                'li.data-type' => $value === 'taskItem',
                'li.data-checked' => in_array($value, ['true', 'false'], true),
                'input.type' => $value === 'checkbox',
                'input.checked' => true,
                'ol.start', 'th.colspan', 'th.rowspan', 'td.colspan', 'td.rowspan' => (bool)preg_match('/^\d{1,3}$/', $value),
                'span.data-type' => $value === 'mention',
                'span.data-id' => self::parseMentionId($value) !== null,
                'span.data-label' => mb_strlen($value) <= 200,
                default => false,
            };
            if ($ok) {
                $el->setAttribute($name, $name === 'checked' ? 'checked' : $value);
            }
        }

        if ($tag === 'a') {
            if (!$el->hasAttribute('href')) {
                return;
            }
            if (!str_starts_with($el->getAttribute('href'), '/')) {
                $el->setAttribute('target', '_blank');
            }
            $el->setAttribute('rel', 'noopener noreferrer nofollow');
        }
        if ($tag === 'input') {
            if ($el->getAttribute('type') !== 'checkbox') {
                $el->parentNode?->removeChild($el);
                return;
            }
            $el->setAttribute('disabled', 'disabled');
        }
        if ($tag === 'span' && $el->getAttribute('data-type') === 'mention' && !$el->hasAttribute('data-id')) {
            $el->removeAttribute('data-type');
        }
    }

    private static function safeHref(string $href): bool
    {
        $href = trim($href);
        if ($href === '' || preg_match('/[\x00-\x1f]/', $href)) {
            return false;
        }
        if (preg_match('~^/app/[A-Za-z0-9/_\-?=&%.#]*$~', $href)) {
            return true;
        }
        if (str_starts_with(strtolower($href), 'mailto:')) {
            return filter_var(substr($href, 7), FILTER_VALIDATE_EMAIL) !== false;
        }
        $scheme = strtolower((string)parse_url($href, PHP_URL_SCHEME));

        return in_array($scheme, ['http', 'https'], true) && filter_var($href, FILTER_VALIDATE_URL) !== false;
    }
}
