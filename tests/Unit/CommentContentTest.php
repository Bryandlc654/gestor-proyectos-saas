<?php

namespace Tests\Unit;

use App\Support\CommentContent;
use PHPUnit\Framework\TestCase;

final class CommentContentTest extends TestCase
{
    public function testHtmlIsSanitized(): void
    {
        $result = CommentContent::fromInput('<p onclick="x()">Hola <strong>equipo</strong><script>alert(1)</script></p><img src=x onerror=alert(1)>', 'html');

        $this->assertSame('html', $result['format']);
        $this->assertSame('<p>Hola <strong>equipo</strong></p>', $result['content']);
        $this->assertSame('Hola equipo', $result['text']);
    }

    public function testEmptyEditorOutputCountsAsEmpty(): void
    {
        $this->assertSame('', CommentContent::fromInput('<p></p><p>  </p>', 'html')['content']);
        $this->assertSame('', CommentContent::fromInput('<script>alert(1)</script>', 'html')['content']);
    }

    public function testCommentWithOnlyAMentionIsNotEmpty(): void
    {
        $result = CommentContent::fromInput('<p><span data-type="mention" data-id="user:3" data-label="Ana"></span></p>', 'html');

        $this->assertNotSame('', $result['content']);
        $this->assertSame([3], CommentContent::mentionedUserIds($result['content'], 'html'));
    }

    public function testLegacyTextIsEscapedWhenRendered(): void
    {
        $result = CommentContent::fromInput("  <b>hola</b>\nadiós  ", 'text');

        $this->assertSame('text', $result['format']);
        $this->assertSame("&lt;b&gt;hola&lt;/b&gt;<br />\nadiós", CommentContent::render($result['content'], $result['format']));
        $this->assertSame([], CommentContent::mentionedUserIds('<span data-type="mention" data-id="user:3">', 'text'), 'En texto plano no hay menciones del editor');
    }

    public function testMentionedUserIdsIgnoresOtherKinds(): void
    {
        $html = CommentContent::fromInput('<p><span data-type="mention" data-id="user:5" data-label="Lucía">@Lucía</span> mira <span data-type="mention" data-id="task:12:1" data-label="Tarea">@Tarea</span> y <span data-type="mention" data-id="user:5" data-label="Lucía">@Lucía</span></p>', 'html')['content'];

        $this->assertSame([5], CommentContent::mentionedUserIds($html, 'html'));
    }

    public function testRejectsHugeComments(): void
    {
        $this->expectException(\DomainException::class);
        CommentContent::fromInput('<p>' . str_repeat('a', CommentContent::MAX_BYTES) . '</p>', 'html');
    }
}
