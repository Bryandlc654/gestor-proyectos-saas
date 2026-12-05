<?php

namespace Tests\Integration;

use App\Controller\TaskController;
use App\Http\Request;
use App\Http\Router;
use App\Repository\ActivityRepository;
use App\Repository\NotificationRepository;
use App\Repository\ProjectRepository;
use App\Repository\TaskRepository;
use App\Service\ExportService;
use App\Service\NotificationService;
use App\Support\Mailer;

/** Tareas internas: el cliente no las ve ni las abre; las subtareas siguen a su tarea principal. */
final class ClientVisibilityTest extends DatabaseTestCase
{
    private function router(array $user): Router
    {
        $router = new Router();
        (new TaskController(
            $user,
            new ProjectRepository(static::$db),
            new TaskRepository(static::$db),
            new ActivityRepository(static::$db),
            new NotificationService(new NotificationRepository(static::$db), new Mailer(false, 'no-reply@test.local', sys_get_temp_dir() . '/vertice-mail-test.log'))
        ))->register($router);
        return $router;
    }

    private function call(array $user, array $body): array
    {
        return $this->router($user)->handle(new Request('POST', [], $body));
    }

    protected function tearDown(): void
    {
        static::$db->exec("DELETE FROM tasks WHERE title LIKE 'Visibilidad %'");
        parent::tearDown();
    }

    public function testInternalTaskIsInvisibleToTheClientAndCascadesToSubtasks(): void
    {
        $tasks = new TaskRepository(static::$db);
        $parentId = $tasks->create(1, 'Visibilidad principal', '', 'media', null, null);

        // Solo el equipo cambia la visibilidad
        [$status] = $this->call(self::CLIENTE, ['action' => 'set_client_hidden', 'project_id' => 1, 'task_id' => $parentId, 'hidden' => '1']);
        $this->assertSame(403, $status);
        [$status, $response] = $this->call(self::ADMIN, ['action' => 'set_client_hidden', 'project_id' => 1, 'task_id' => $parentId, 'hidden' => '1']);
        $this->assertSame(200, $status);
        $this->assertTrue($response['client_hidden']);

        // Una subtarea nueva de una tarea interna también es interna
        [$status, $response] = $this->call(self::ADMIN, ['action' => 'create_subtask', 'project_id' => 1, 'parent_task_id' => $parentId, 'title' => 'Visibilidad sub']);
        $this->assertSame(200, $status);
        $subId = (int)$response['subtask']['id'];
        $this->assertArrayHasKey($subId, $tasks->hiddenTaskIds(1));

        // El cliente no puede abrir ninguna de las dos; el equipo sí, y ve la marca
        foreach ([$parentId, $subId] as $id) {
            [$status] = $this->call(self::CLIENTE, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => $id]);
            $this->assertSame(422, $status, 'El cliente no abre una tarea interna');
        }
        [$status, $response] = $this->call(self::ADMIN, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => $subId]);
        $this->assertSame(200, $status);
        $this->assertTrue($response['task']['client_hidden']);
        $this->assertTrue($response['task']['parent_client_hidden']);

        // La subtarea no se puede hacer visible mientras su principal sea interna
        [$status] = $this->call(self::ADMIN, ['action' => 'set_client_hidden', 'project_id' => 1, 'task_id' => $subId, 'hidden' => '0']);
        $this->assertSame(422, $status);

        // Filtro SQL usado por listas, calendario, buscador, Gantt y exportación
        $count = static fn(string $role): int => (int)static::$db->query(
            "SELECT COUNT(*) FROM tasks t WHERE t.title LIKE 'Visibilidad %' AND " . TaskRepository::clientFilterSql($role)
        )->fetchColumn();
        $this->assertSame(0, $count('cliente'));
        $this->assertSame(2, $count('admin'));

        $export = new ExportService(static::$db, new ProjectRepository(static::$db), new ActivityRepository(static::$db));
        $titles = array_column($export->tasks(self::CLIENTE['id'], 'cliente', [])['rows'], 0);
        $this->assertNotContains('Visibilidad principal', $titles);

        // Al hacer visible la principal, la subtarea vuelve a verse
        [$status] = $this->call(self::ADMIN, ['action' => 'set_client_hidden', 'project_id' => 1, 'task_id' => $parentId, 'hidden' => '0']);
        $this->assertSame(200, $status);
        $this->assertSame([], $tasks->hiddenTaskIds(1));
        [$status, $response] = $this->call(self::CLIENTE, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => $parentId]);
        $this->assertSame(200, $status);
        $this->assertCount(1, $response['subtasks']);
    }

    public function testClientDetailHidesInternalSubtasksOfAVisibleTask(): void
    {
        $tasks = new TaskRepository(static::$db);
        $parentId = $tasks->create(1, 'Visibilidad visible', '', 'media', null, null);
        $subId = $tasks->create(1, 'Visibilidad sub interna', '', 'media', null, null, $parentId);
        $tasks->setClientHidden($subId, 1, true);

        [, $response] = $this->call(self::CLIENTE, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => $parentId]);
        $this->assertSame([], $response['subtasks']);
        [, $response] = $this->call(self::ADMIN, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => $parentId]);
        $this->assertCount(1, $response['subtasks']);
    }
}
