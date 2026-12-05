<?php

namespace App\Support;

/**
 * Contenido de un comentario (notas del proyecto, respuestas y comentarios de tarea).
 *
 * - 'html': escrito con el editor enriquecido; se guarda saneado con HtmlSanitizer.
 * - 'text': comentarios antiguos o enviados por clientes sin editor; se escapa al mostrarlo.
 */
final class CommentContent
{
    public const FORMATS = ['text', 'html'];

    /** La columna es TEXT (64 KB): margen para el HTML del editor. */
    public const MAX_BYTES = 60_000;

    /**
     * Normaliza lo enviado por el cliente.
     *
     * @return array{content: string, format: string, text: string} text = texto plano (para saber si está vacío)
     */
    public static function fromInput(string $content, string $format): array
    {
        if ($format !== 'html') {
            $content = trim($content);
            return ['content' => $content, 'format' => 'text', 'text' => $content];
        }
        if (strlen($content) > self::MAX_BYTES) {
            throw new \DomainException('El comentario es demasiado largo.');
        }
        $clean = HtmlSanitizer::clean($content);
        $text = HtmlSanitizer::toText($clean);
        // Un comentario con solo una mención no tiene texto plano propio, pero sí contenido
        $hasMention = HtmlSanitizer::mentions($clean) !== [];

        return ['content' => ($text === '' && !$hasMention) ? '' : $clean, 'format' => 'html', 'text' => $text !== '' ? $text : ($hasMention ? '@' : '')];
    }

    /** HTML seguro para mostrar. */
    public static function render(string $content, string $format): string
    {
        return $format === 'html' ? $content : nl2br(Html::e($content));
    }

    /** Ids de usuarios mencionados con el editor (<span data-type="mention" data-id="user:ID">). */
    public static function mentionedUserIds(string $content, string $format): array
    {
        if ($format !== 'html') {
            return [];
        }
        $ids = [];
        foreach (HtmlSanitizer::mentions($content) as $mention) {
            if ($mention['kind'] === 'user') {
                $ids[] = $mention['id'];
            }
        }
        return array_values(array_unique($ids));
    }
}
