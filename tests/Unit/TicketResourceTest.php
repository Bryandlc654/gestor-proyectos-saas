<?php

namespace Tests\Unit;

use App\Support\TicketResource;
use PHPUnit\Framework\TestCase;

final class TicketResourceTest extends TestCase
{
    private function row(string $description, ?string $format): array
    {
        $row = [
            'id' => 7, 'project_id' => 2, 'title' => 'Error al pagar', 'description' => $description,
            'priority' => 'alta', 'status' => 'abierto', 'external_source' => null, 'external_id' => null,
            'external_requester_name' => null, 'external_requester_email' => null, 'external_url' => null,
            'user_id' => 3, 'author_name' => 'Ana', 'created_at' => '2026-12-05 10:00:00', 'updated_at' => null,
        ];
        if ($format !== null) {
            $row['description_format'] = $format;
        }
        return $row;
    }

    public function testHtmlDescriptionIsExposedAsPlainTextPlusSafeHtml(): void
    {
        $resource = TicketResource::fromRow($this->row('<p>El pago <strong>falla</strong></p><ul><li>Visa</li></ul>', 'html'));

        $this->assertSame("El pago falla\nVisa", $resource['description'], 'La API y los webhooks siguen recibiendo texto plano');
        $this->assertSame('<p>El pago <strong>falla</strong></p><ul><li>Visa</li></ul>', $resource['description_html']);
    }

    public function testPlainTextDescriptionStaysUnchangedAndHtmlIsEscaped(): void
    {
        $resource = TicketResource::fromRow($this->row("<b>no es html</b>\nlínea 2", 'text'));

        $this->assertSame("<b>no es html</b>\nlínea 2", $resource['description']);
        $this->assertSame("&lt;b&gt;no es html&lt;/b&gt;<br />\nlínea 2", $resource['description_html']);
    }

    public function testRowsWithoutFormatColumnAreTreatedAsText(): void
    {
        $resource = TicketResource::fromRow($this->row('Hola', null));

        $this->assertSame('Hola', $resource['description']);
        $this->assertSame('Hola', $resource['description_html']);
    }
}
