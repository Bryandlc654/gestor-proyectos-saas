<?php

namespace Tests\Integration;

use App\Controller\TaskController;
use App\Http\Request;
use App\Http\Router;
use App\Repository\ProjectRepository;
use App\Repository\TaskRepository;

final class TaskControllerTest extends DatabaseTestCase
{
    /** @return array{0: int, 1: array} */
    private function call(array $user, array $body): array
    {
        $router = new Router();
        (new TaskController($user, new ProjectRepository(static::$db), new TaskRepository(static::$db)))->register($router);
        return $router->handle(new Request('POST', [], $body));
    }

    public function testCollaboratorCreatesTaskAssignedToMember(): void
    {
        [$status, $res] = $this->call(self::COLABORADOR, [
            'action' => 'create', 'project_id' => 1, 'title' => '<b>Nueva</b>', 'priority' => 'alta', 'assigned_user_id' => 3,
        ]);

        $this->assertSame(200, $status);
        $this->assertTrue($res['success']);
        $this->assertSame('&lt;b&gt;Nueva&lt;/b&gt;', $res['task']['title'], 'El título se devuelve escapado');
        $this->assertSame('Ana Colaboradora', $res['task']['assigned_to']);

        $row = static::$db->query("SELECT assigned_user_id, priority FROM tasks WHERE id = {$res['task']['id']}")->fetch();
        $this->assertSame(['assigned_user_id' => 3, 'priority' => 'alta'], $row);
    }

    public function testRejectsAssigneeOutsideProject(): void
    {
        [, $res] = $this->call(self::ADMIN, ['action' => 'create', 'project_id' => 2, 'title' => 'X', 'assigned_user_id' => 4]);

        $this->assertFalse($res['success']);
        $this->assertSame('El responsable debe ser miembro del proyecto', $res['message']);
    }

    public function testClientCannotCreateOrChangeStatus(): void
    {
        [$status] = $this->call(self::CLIENTE, ['action' => 'create', 'project_id' => 1, 'title' => 'X']);
        $this->assertSame(403, $status);

        [$status] = $this->call(self::CLIENTE, ['action' => 'update_status', 'project_id' => 1, 'task_id' => 1, 'status' => 'completada']);
        $this->assertSame(403, $status);
    }

    public function testCollaboratorCannotDelete(): void
    {
        [$status, $res] = $this->call(self::COLABORADOR, ['action' => 'delete', 'project_id' => 1, 'task_id' => 1]);

        $this->assertSame(403, $status);
        $this->assertNotFalse(static::$db->query("SELECT id FROM tasks WHERE id = 1")->fetchColumn());
    }

    public function testNoAccessToForeignProject(): void
    {
        [$status, $res] = $this->call(self::CLIENTE, ['action' => 'get_detail', 'project_id' => 2, 'task_id' => 1]);

        $this->assertSame(403, $status);
        $this->assertSame('Acceso denegado al proyecto', $res['message']);
    }

    public function testCannotModifyTaskOfAnotherProjectThroughOwnProject(): void
    {
        $foreignTask = static::$db->query("SELECT id FROM tasks WHERE project_id = 1 LIMIT 1")->fetchColumn();
        static::$db->exec("UPDATE tasks SET status = 'pendiente' WHERE id = {$foreignTask}");

        // El PM tiene acceso al proyecto 2, pero la tarea es del proyecto 1
        $this->call(self::PM, ['action' => 'update_status', 'project_id' => 2, 'task_id' => $foreignTask, 'status' => 'completada']);

        $this->assertSame('pendiente', static::$db->query("SELECT status FROM tasks WHERE id = {$foreignTask}")->fetchColumn());
    }

    public function testProjectIsResolvedFromTaskWhenMissing(): void
    {
        [$status, $res] = $this->call(self::COLABORADOR, ['action' => 'update_status', 'task_id' => 1, 'status' => 'en_progreso']);

        $this->assertSame(200, $status);
        $this->assertSame('en_progreso', static::$db->query("SELECT status FROM tasks WHERE id = 1")->fetchColumn());
    }

    public function testDetailHidesActivityFromClients(): void
    {
        static::$db->exec("INSERT INTO comments (project_id, task_id, user_id, content) VALUES (1, 1, 3, 'Nota interna')");

        [, $staff] = $this->call(self::COLABORADOR, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => 1]);
        [, $client] = $this->call(self::CLIENTE, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => 1]);

        $this->assertNotEmpty($staff['comments']);
        $this->assertSame([], $client['comments']);
        $this->assertTrue($client['permissions']['is_cliente']);
        $this->assertFalse($client['permissions']['can_edit']);
    }

    public function testUpdateClearsLegacyTextAssignee(): void
    {
        static::$db->exec("UPDATE tasks SET assigned_user_id = NULL, assigned_to = 'Equipo QA' WHERE id = 2");

        [, $before] = $this->call(self::ADMIN, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => 2]);
        $this->assertSame('Equipo QA', $before['task']['assigned_to'], 'El texto heredado se muestra mientras no hay usuario');

        $this->call(self::ADMIN, ['action' => 'update', 'project_id' => 1, 'task_id' => 2, 'title' => 'Stripe', 'assigned_user_id' => 2]);

        $row = static::$db->query("SELECT assigned_user_id, assigned_to FROM tasks WHERE id = 2")->fetch();
        $this->assertSame(['assigned_user_id' => 2, 'assigned_to' => null], $row);
    }

    public function testCreatesTaskWithSeveralAssigneesAndKeepsFirstAsPrincipal(): void
    {
        [$status, $res] = $this->call(self::ADMIN, [
            'action' => 'create', 'project_id' => 1, 'title' => 'Compartida', 'assigned_user_ids' => '3,2,3',
        ]);

        $this->assertSame(200, $status);
        $this->assertSame([3, 2], $res['task']['assignee_ids'], 'Sin repetidos y en el orden elegido');
        $taskId = (int)$res['task']['id'];
        $this->assertSame(3, (int)static::$db->query("SELECT assigned_user_id FROM tasks WHERE id = {$taskId}")->fetchColumn());
        $this->assertSame(
            [3, 2],
            array_map('intval', static::$db->query("SELECT user_id FROM task_assignees WHERE task_id = {$taskId} ORDER BY position")->fetchAll(\PDO::FETCH_COLUMN))
        );

        [, $detail] = $this->call(self::ADMIN, ['action' => 'get_detail', 'project_id' => 1, 'task_id' => $taskId]);
        $this->assertSame([3, 2], array_column($detail['task']['assignees'], 'id'));
    }

    public function testUpdateReplacesAssigneesAndEmptyListUnassigns(): void
    {
        [, $res] = $this->call(self::ADMIN, ['action' => 'create', 'project_id' => 1, 'title' => 'Reasignable', 'assigned_user_ids' => '3']);
        $taskId = (int)$res['task']['id'];
        $base = ['action' => 'update', 'project_id' => 1, 'task_id' => $taskId, 'title' => 'Reasignable', 'priority' => 'media'];

        [$status, $updated] = $this->call(self::ADMIN, $base + ['assigned_user_ids' => '2,3']);
        $this->assertSame(200, $status);
        $this->assertSame([2, 3], $updated['task']['assignee_ids']);
        $this->assertSame(2, (int)static::$db->query("SELECT assigned_user_id FROM tasks WHERE id = {$taskId}")->fetchColumn());

        $this->call(self::ADMIN, $base + ['assigned_user_ids' => '']);
        $this->assertNull(static::$db->query("SELECT assigned_user_id FROM tasks WHERE id = {$taskId}")->fetchColumn() ?: null);
        $this->assertSame(0, (int)static::$db->query("SELECT COUNT(*) FROM task_assignees WHERE task_id = {$taskId}")->fetchColumn());
    }

    public function testRejectsListWithSomeoneOutsideProject(): void
    {
        [, $res] = $this->call(self::ADMIN, ['action' => 'create', 'project_id' => 1, 'title' => 'X', 'assigned_user_ids' => '3,6']);

        $this->assertFalse($res['success']);
        $this->assertSame('El responsable debe ser miembro del proyecto', $res['message']);
    }
    // --- Tareas sin proyecto (creadas desde el módulo de Tareas) ---

    private function generalTask(int $agencyId, int $createdBy, string $title = 'General'): int
    {
        return (new TaskRepository(static::$db))->createGeneral($agencyId, $createdBy, $title, '', 'media', null, null);
    }

    public function testGeneralTaskIsVisibleToCreatorAssigneesAndAdminOnly(): void
    {
        $repo = new TaskRepository(static::$db);
        $taskId = $this->generalTask(1, 2);

        $this->assertNull(static::$db->query("SELECT project_id FROM tasks WHERE id = {$taskId}")->fetchColumn());
        $this->assertNotNull($repo->findVisibleGeneral($taskId, 1, 2, 'project_manager'), 'Su creador la ve');
        $this->assertNotNull($repo->findVisibleGeneral($taskId, 1, 1, 'admin'), 'El admin de la agencia la ve');
        $this->assertNull($repo->findVisibleGeneral($taskId, 1, 3, 'colaborador'), 'Otro colaborador no la ve');
        $this->assertNull($repo->findVisibleGeneral($taskId, 1, 4, 'cliente'), 'Un cliente no la ve');
        $this->assertNull($repo->findVisibleGeneral($taskId, 2, 5, 'admin'), 'El admin de otra agencia no la ve');

        $repo->setAssignees($taskId, null, [3]);
        $this->assertNotNull($repo->findVisibleGeneral($taskId, 1, 3, 'colaborador'), 'Al asignarla, el responsable la ve');
    }

    public function testCreatorEditsAndCompletesGeneralTask(): void
    {
        $taskId = $this->generalTask(1, 2);
        $pm = self::PM + ['agency_id' => 1];

        [$status, $res] = $this->call($pm, ['action' => 'get_detail', 'task_id' => $taskId]);
        $this->assertSame(200, $status);
        $this->assertTrue($res['general']);
        $this->assertTrue($res['permissions']['can_delete']);

        [$status] = $this->call($pm, ['action' => 'update', 'task_id' => $taskId, 'title' => 'Renombrada', 'assigned_user_ids' => '3']);
        $this->assertSame(200, $status);
        [$status] = $this->call($pm, ['action' => 'update_status', 'task_id' => $taskId, 'status' => 'completada']);
        $this->assertSame(200, $status);

        $row = static::$db->query("SELECT title, status, assigned_user_id, project_id FROM tasks WHERE id = {$taskId}")->fetch();
        $this->assertSame(['title' => 'Renombrada', 'status' => 'completada', 'assigned_user_id' => 3, 'project_id' => null], $row);
    }

    public function testGeneralTaskRejectsAssigneeOutsideAgency(): void
    {
        $taskId = $this->generalTask(1, 2);

        [, $res] = $this->call(self::PM + ['agency_id' => 1], ['action' => 'update', 'task_id' => $taskId, 'title' => 'X', 'assigned_user_ids' => '6']);

        $this->assertFalse($res['success']);
        $this->assertSame('El responsable debe ser miembro de la agencia', $res['message']);
    }

    public function testOthersCannotTouchGeneralTask(): void
    {
        $taskId = $this->generalTask(1, 2);

        [$status] = $this->call(self::COLABORADOR + ['agency_id' => 1], ['action' => 'update_status', 'task_id' => $taskId, 'status' => 'completada']);
        $this->assertSame(403, $status);
        [$status] = $this->call(self::ADMIN_B + ['agency_id' => 2], ['action' => 'delete', 'task_id' => $taskId]);
        $this->assertSame(403, $status);
        // Pasar un proyecto propio no da acceso a la tarea general
        $this->call(self::ADMIN_B + ['agency_id' => 2], ['action' => 'update_status', 'project_id' => 3, 'task_id' => $taskId, 'status' => 'completada']);

        $this->assertSame('pendiente', static::$db->query("SELECT status FROM tasks WHERE id = {$taskId}")->fetchColumn());
    }

    public function testAssigneeCanEditButNotDeleteGeneralTask(): void
    {
        $taskId = $this->generalTask(1, 2);
        (new TaskRepository(static::$db))->setAssignees($taskId, null, [3]);
        $colaborador = self::COLABORADOR + ['agency_id' => 1];

        [$status] = $this->call($colaborador, ['action' => 'update_status', 'task_id' => $taskId, 'status' => 'en_progreso']);
        $this->assertSame(200, $status);
        [$status] = $this->call($colaborador, ['action' => 'delete', 'task_id' => $taskId]);
        $this->assertSame(403, $status);
        [$status] = $this->call(self::ADMIN + ['agency_id' => 1], ['action' => 'delete', 'task_id' => $taskId]);
        $this->assertSame(200, $status);
        $this->assertFalse(static::$db->query("SELECT id FROM tasks WHERE id = {$taskId}")->fetchColumn());
    }

    public function testCreateFromProjectViewStillRequiresProject(): void
    {
        [$status] = $this->call(self::ADMIN + ['agency_id' => 1], ['action' => 'create', 'title' => 'Sin proyecto']);

        $this->assertSame(403, $status);
    }
    public function testAssignsProjectToGeneralTask(): void
    {
        $taskId = $this->generalTask(1, 2, 'Para mover');
        (new TaskRepository(static::$db))->setAssignees($taskId, null, [3]);

        [$status, $res] = $this->call(self::PM + ['agency_id' => 1], ['action' => 'assign_project', 'task_id' => $taskId, 'target_project_id' => 2]);

        $this->assertSame(200, $status);
        $this->assertSame(2, $res['project_id']);
        $row = static::$db->query("SELECT project_id, agency_id FROM tasks WHERE id = {$taskId}")->fetch();
        $this->assertSame(['project_id' => 2, 'agency_id' => null], $row);

        // Ya es una tarea del proyecto: se gestiona con los permisos del proyecto y no se puede volver a mover
        [$status] = $this->call(self::COLABORADOR + ['agency_id' => 1], ['action' => 'get_detail', 'task_id' => $taskId]);
        $this->assertSame(200, $status);
        [, $res] = $this->call(self::PM + ['agency_id' => 1], ['action' => 'assign_project', 'task_id' => $taskId, 'target_project_id' => 1]);
        $this->assertFalse($res['success']);
        $this->assertSame(2, (int)static::$db->query("SELECT project_id FROM tasks WHERE id = {$taskId}")->fetchColumn());
    }

    public function testAssignProjectRejectsAssigneeOutsideProject(): void
    {
        static::$db->exec("INSERT INTO users (id, agency_id, name, email, role, password) VALUES (70, 1, 'Eva Externa', 'eva@demo.com', 'colaborador', 'x')");
        $taskId = $this->generalTask(1, 1);
        (new TaskRepository(static::$db))->setAssignees($taskId, null, [70]);

        [, $res] = $this->call(self::ADMIN + ['agency_id' => 1], ['action' => 'assign_project', 'task_id' => $taskId, 'target_project_id' => 1]);

        $this->assertFalse($res['success']);
        $this->assertStringContainsString('Eva Externa no es miembro del proyecto', $res['message']);
        $this->assertNull(static::$db->query("SELECT project_id FROM tasks WHERE id = {$taskId}")->fetchColumn());
    }

    public function testCannotAssignGeneralTaskToForeignProjectOrSomeoneElsesTask(): void
    {
        $taskId = $this->generalTask(1, 2);

        [$status] = $this->call(self::PM + ['agency_id' => 1], ['action' => 'assign_project', 'task_id' => $taskId, 'target_project_id' => 3]);
        $this->assertSame(403, $status, 'El proyecto 3 es de otra agencia');
        [, $res] = $this->call(self::COLABORADOR + ['agency_id' => 1], ['action' => 'assign_project', 'task_id' => $taskId, 'target_project_id' => 1]);
        $this->assertFalse($res['success'], 'El colaborador no ve la tarea general de otro');

        $this->assertNull(static::$db->query("SELECT project_id FROM tasks WHERE id = {$taskId}")->fetchColumn());
    }
}
