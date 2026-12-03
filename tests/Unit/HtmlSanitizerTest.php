<?php

namespace Tests\Unit;

use App\Support\HtmlSanitizer;
use PHPUnit\Framework\TestCase;

final class HtmlSanitizerTest extends TestCase
{
    public function testRemovesScriptsAndHandlers(): void
    {
        $html = HtmlSanitizer::clean('<p onclick="x()">Hola <script>alert(1)</script><img src=x onerror=alert(1)><b style="color:red">mundo</b></p><style>p{}</style>');
        $this->assertSame('<p>Hola <b>mundo</b></p>', $html);
    }

    public function testLinks(): void
    {
        $this->assertSame('<p><a href="https://example.com" target="_blank" rel="noopener noreferrer nofollow">x</a></p>', HtmlSanitizer::clean('<p><a href="https://example.com" class="z">x</a></p>'));
        $this->assertSame('<p><a>x</a></p>', HtmlSanitizer::clean('<p><a href="javascript:alert(1)">x</a></p>'));
        $this->assertSame('<p><a>x</a></p>', HtmlSanitizer::clean('<p><a href="JaVaScRiPt:alert(1)">x</a></p>'));
        $this->assertSame('<p><a href="/app/projects/5" rel="noopener noreferrer nofollow">x</a></p>', HtmlSanitizer::clean('<p><a href="/app/projects/5">x</a></p>'));
    }

    public function testUnwrapsUnknownTagsKeepingText(): void
    {
        $this->assertSame('<p>uno <strong>dos</strong></p>', HtmlSanitizer::clean('<section><p>uno <font><strong>dos</strong></font></p></section>'));
    }

    public function testTaskListAndMentions(): void
    {
        $in = '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Hecho <span data-type="mention" data-id="user:3" data-label="Ana" class="m">@Ana</span></p></div></li></ul>';
        $out = HtmlSanitizer::clean($in);
        $this->assertStringContainsString('data-type="taskList"', $out);
        $this->assertStringContainsString('data-checked="true"', $out);
        $this->assertStringContainsString('<input type="checkbox" checked disabled>', $out);
        $this->assertStringContainsString('<span data-type="mention" data-id="user:3" data-label="Ana">@Ana</span>', $out);
        $this->assertSame([['kind' => 'user', 'id' => 3, 'label' => 'Ana']], HtmlSanitizer::mentions($out));
    }

    public function testInvalidMentionIdIsDropped(): void
    {
        $out = HtmlSanitizer::clean('<p><span data-type="mention" data-id="evil:1" data-label="x">@x</span></p>');
        $this->assertSame('<p><span data-label="x">@x</span></p>', $out);
        $this->assertSame([], HtmlSanitizer::mentions($out));
        $this->assertSame(['kind' => 'task', 'id' => 12], HtmlSanitizer::parseMentionId('task:12:5'));
    }

    public function testTextExtractionAndUtf8(): void
    {
        $out = HtmlSanitizer::clean('<h2>Título ñ</h2><p>Línea &amp; más</p>');
        $this->assertSame('<h2>Título ñ</h2><p>Línea &amp; más</p>', $out);
        $this->assertSame("Título ñ\nLínea & más", HtmlSanitizer::toText($out));
    }
}
