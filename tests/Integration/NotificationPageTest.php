<?php

namespace Tests\Integration;

use App\Repository\NotificationRepository;

final class NotificationPageTest extends DatabaseTestCase
{
    public function testPagesFiltersAndCategoriesAreScopedToUser(): void
    {
        $repo = new NotificationRepository(static::$db);
        static::$db->exec('DELETE FROM notifications');
        for ($i = 1; $i <= 30; $i++) {
            $repo->create(1, 3, $i % 3 === 0 ? 'project.created' : 'task.assigned', "Aviso {$i}", null, '/tasks');
        }
        $repo->create(2, 6, 'invoice.created', 'De otra agencia', null, null);
        $repo->markRead((int)static::$db->query("SELECT MIN(id) FROM notifications WHERE user_id = 3")->fetchColumn(), 3);

        $first = $repo->page(3, 1, 25);
        $this->assertSame(30, $first['total']);
        $this->assertCount(25, $first['items']);
        $this->assertSame('Aviso 30', $first['items'][0]['title'], 'Las más recientes primero');
        $this->assertSame(29, $first['unread']);
        $this->assertSame(['project', 'task'], $first['categories']);

        $this->assertCount(5, $repo->page(3, 2, 25)['items']);
        $this->assertSame(29, $repo->page(3, 1, 25, true)['total']);
        $this->assertSame(10, $repo->page(3, 1, 25, false, 'project')['total']);
        $this->assertSame(0, $repo->page(3, 1, 25, false, 'invoice')['total'], 'No ve las de otros usuarios');
    }
}
