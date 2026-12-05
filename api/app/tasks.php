<?php
// api/app/tasks.php - Listado y cambio de estado de tareas para React.
require_once __DIR__ . '/_bootstrap.php';

$visibleIds = array_values(array_map('intval', projectRepository()->visibleProjectIds($userId, $role)));
$in = $visibleIds === [] ? 'IN (0)' : 'IN (' . implode(',', $visibleIds) . ')';
// Tareas sin proyecto ("generales"): de la agencia del usuario, visibles para su creador, responsables y admins.
[$generalSql, $generalParams] = taskRepository()->generalVisibilitySql($agencyId, $userId, $role);

/** Tareas generales visibles entre las filas dadas, por id. */
$visibleGeneralIds = static function (array $rows) use ($generalSql, $generalParams): array {
    $ids = [];
    foreach ($rows as $row) {
        if ($row['project_id'] === null) $ids[] = (int)$row['id'];
    }
    if ($ids === []) return [];
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = getDB()->prepare("SELECT t.id FROM tasks t WHERE t.id IN ($placeholders) AND {$generalSql}");
    $stmt->execute([...$ids, ...$generalParams]);
    return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
};

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $action = (string)($_POST['action'] ?? 'update_status');

    if ($action === 'create') {
        // El proyecto es opcional: sin él, la tarea queda como tarea general de la agencia.
        $projectId = (int)($_POST['project_id'] ?? 0);
        $projectId = $projectId > 0 ? $projectId : null;
        if ($projectId !== null) {
            if (!in_array($projectId, $visibleIds, true)) {
                appJson(['error' => 'Proyecto no válido'], 422);
            }
            if (!canEditProjectTasks($projectId, $userId, $role)) {
                appJson(['error' => 'No tienes permisos para crear tareas en este proyecto'], 403);
            }
        } elseif ($role === 'cliente' || $agencyId <= 0) {
            appJson(['error' => 'Selecciona un proyecto para la tarea'], 422);
        }

        $title = trim((string)($_POST['title'] ?? ''));
        $description = trim((string)($_POST['description'] ?? ''));
        $priority = in_array($_POST['priority'] ?? '', ['baja', 'media', 'alta', 'urgente'], true) ? (string)$_POST['priority'] : 'media';
        $dueDate = trim((string)($_POST['due_date'] ?? ''));
        if ($dueDate !== '' && !isIsoDate($dueDate)) {
            appJson(['error' => 'La fecha de vencimiento no es válida.'], 422);
        }
        $dueDate = $dueDate !== '' ? $dueDate : null;
        $assigneeIds = appAssigneeIds();
        $requestedStatus = trim((string)($_POST['status'] ?? ''));
        $validStatuses = array_column(taskStatuses(), 'key');
        if ($title === '' || mb_strlen($title) > 255) {
            appJson(['error' => 'El título es obligatorio (máximo 255 caracteres).'], 422);
        }
        foreach ($assigneeIds as $assigneeId) {
            $valid = $projectId !== null
                ? projectRepository()->assigneeName($assigneeId, $projectId) !== null
                : taskRepository()->agencyMemberName($assigneeId, $agencyId) !== null;
            if (!$valid) {
                appJson(['error' => $projectId !== null ? 'El responsable debe ser miembro del proyecto' : 'El responsable debe ser miembro de la agencia'], 422);
            }
        }

        $taskId = $projectId !== null
            ? taskRepository()->create($projectId, $title, $description, $priority, $assigneeIds[0] ?? null, $dueDate, null, $dueDate, false)
            : taskRepository()->createGeneral($agencyId, $userId, $title, $description, $priority, $assigneeIds[0] ?? null, $dueDate, $dueDate);
        taskRepository()->setAssignees($taskId, $projectId, $assigneeIds);
        if (in_array($requestedStatus, $validStatuses, true)) {
            taskRepository()->updateStatus($taskId, $projectId, $requestedStatus);
        }
        activityRepository()->logByUser($userId, $projectId, 'task.created', 'Creó la tarea "' . $title . '"');
        $projectName = $projectId !== null ? (projectRepository()->name($projectId) ?? 'un proyecto') : '';
        foreach ($assigneeIds as $assigneeId) {
            if ($assigneeId === $userId) continue;
            try { notificationService()->notifyTaskAssignment($assigneeId, $title, $projectId, $projectName); } catch (\Throwable $e) { error_log('Notificación tarea: ' . $e->getMessage()); }
        }

        appJson([
            'success' => true,
            'id' => $taskId,
            'status' => in_array($requestedStatus, $validStatuses, true) ? $requestedStatus : null,
            'message' => 'Tarea creada correctamente.',
        ]);
    }

    if ($action === 'reschedule') {
        $taskId = (int)($_POST['task_id'] ?? 0);
        $dueDate = trim((string)($_POST['due_date'] ?? ''));
        if ($taskId <= 0 || !isIsoDate($dueDate)) {
            appJson(['error' => 'Datos de reprogramación no válidos'], 422);
        }
        $stmt = getDB()->prepare('SELECT id, project_id, title, start_date FROM tasks WHERE id = ?');
        $stmt->execute([$taskId]);
        $task = $stmt->fetch(PDO::FETCH_ASSOC);
        $isGeneral = $task !== false && $task['project_id'] === null;
        if ($task === false || ($isGeneral ? $visibleGeneralIds([$task]) === [] : !in_array((int)$task['project_id'], $visibleIds, true))) {
            appJson(['error' => 'Tarea no encontrada'], 404);
        }
        if (!$isGeneral && !canEditProjectTasks((int)$task['project_id'], $userId, $role)) {
            appJson(['error' => 'No tienes permisos para reprogramar esta tarea'], 403);
        }
        $taskProjectId = $isGeneral ? null : (int)$task['project_id'];
        // El cronograma envía también el inicio (mover la barra completa); el calendario solo el vencimiento.
        $postedStart = trim((string)($_POST['start_date'] ?? ''));
        $startDate = isIsoDate($postedStart) ? $postedStart : (string)($task['start_date'] ?? '');
        if ($startDate === '' || $startDate > $dueDate) $startDate = $dueDate;
        taskRepository()->reschedule($taskId, $taskProjectId, $startDate, $dueDate);
        activityRepository()->logByUser($userId, $taskProjectId, 'task.rescheduled', 'Reprogramó la tarea "' . $task['title'] . '" al ' . $dueDate);
        appJson(['success' => true, 'due_date' => $dueDate, 'message' => 'Tarea reprogramada.']);
    }

    if ($action === 'bulk_delete') {
        $idsRaw = $_POST['task_ids'] ?? '[]';
        if (is_string($idsRaw)) {
            $decoded = json_decode($idsRaw, true);
            $idsRaw = is_array($decoded) ? $decoded : [];
        }
        $taskIds = array_values(array_unique(array_filter(array_map('intval', is_array($idsRaw) ? $idsRaw : []))));
        if ($taskIds === []) appJson(['error' => 'Selecciona al menos una tarea'], 422);

        $placeholders = implode(',', array_fill(0, count($taskIds), '?'));
        $stmt = getDB()->prepare("SELECT id, project_id, title, created_by FROM tasks WHERE id IN ($placeholders)");
        $stmt->execute($taskIds);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        projectRepository()->primeAccessContexts(array_filter(array_column($rows, "project_id")), $userId, $role);
        if (count($rows) !== count($taskIds)) appJson(['error' => 'Alguna de las tareas ya no existe'], 404);
        $generalOk = $visibleGeneralIds($rows);
        foreach ($rows as $row) {
            $allowed = $row['project_id'] === null
                ? in_array((int)$row['id'], $generalOk, true) && taskRepository()->canDeleteGeneral($row, $userId, $role)
                : in_array((int)$row['project_id'], $visibleIds, true) && canDeleteProjectTasks((int)$row['project_id'], $userId, $role);
            if (!$allowed) {
                appJson(['error' => 'No tienes permisos para eliminar todas las tareas seleccionadas'], 403);
            }
        }
        foreach ($rows as $row) {
            taskRepository()->delete((int)$row['id'], $row['project_id'] !== null ? (int)$row['project_id'] : null);
        }
        activityRepository()->logByUser($userId, null, 'task.bulk_delete', 'Eliminó ' . count($rows) . ' tareas');
        appJson(['success' => true, 'deleted' => count($rows), 'message' => 'Tareas eliminadas.']);
    }

    if ($action === 'bulk_status' || $action === 'bulk_assign') {
        $idsRaw = $_POST['task_ids'] ?? '[]';
        if (is_string($idsRaw)) {
            $decoded = json_decode($idsRaw, true);
            $idsRaw = is_array($decoded) ? $decoded : [];
        }
        $taskIds = array_values(array_unique(array_filter(array_map('intval', is_array($idsRaw) ? $idsRaw : []))));
        if ($taskIds === []) {
            appJson(['error' => 'Selecciona al menos una tarea'], 422);
        }

        $placeholders = implode(',', array_fill(0, count($taskIds), '?'));
        $stmt = getDB()->prepare("SELECT id, project_id, title FROM tasks WHERE id IN ($placeholders)");
        $stmt->execute($taskIds);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        projectRepository()->primeAccessContexts(array_filter(array_column($rows, "project_id")), $userId, $role);
        if (count($rows) !== count($taskIds)) {
            appJson(['error' => 'Alguna de las tareas ya no existe'], 404);
        }
        $generalOk = $visibleGeneralIds($rows);
        foreach ($rows as $row) {
            $allowed = $row['project_id'] === null
                ? in_array((int)$row['id'], $generalOk, true)
                : in_array((int)$row['project_id'], $visibleIds, true) && canEditProjectTasks((int)$row['project_id'], $userId, $role);
            if (!$allowed) {
                appJson(['error' => 'No tienes permisos sobre todas las tareas seleccionadas'], 403);
            }
        }
        $rowProject = static fn(array $row): ?int => $row['project_id'] !== null ? (int)$row['project_id'] : null;

        if ($action === 'bulk_status') {
            $status = trim((string)($_POST['status'] ?? ''));
            if (!in_array($status, array_column(taskStatuses(), 'key'), true)) {
                appJson(['error' => 'Estado no válido'], 422);
            }
            foreach ($rows as $row) {
                taskRepository()->updateStatus((int)$row['id'], $rowProject($row), $status);
            }
            activityRepository()->logByUser($userId, null, 'task.bulk_status', 'Cambió ' . count($rows) . ' tareas a ' . taskStatusLabel($status));
            appJson(['success' => true, 'updated' => count($rows), 'message' => 'Tareas actualizadas.']);
        }

        $assignedUserId = (int)($_POST['assigned_user_id'] ?? 0);
        $assignee = $assignedUserId > 0 ? $assignedUserId : null;
        if ($assignee !== null) {
            $checkedProjects = [];
            foreach ($rows as $row) {
                $projectId = (int)$row['project_id'];
                if (isset($checkedProjects[$projectId])) continue;
                $valid = $projectId > 0
                    ? projectRepository()->assigneeName($assignee, $projectId) !== null
                    : taskRepository()->agencyMemberName($assignee, $agencyId) !== null;
                if (!$valid) {
                    appJson(['error' => 'El responsable debe pertenecer a todos los proyectos seleccionados'], 422);
                }
                $checkedProjects[$projectId] = true;
            }
        }

        // Asignación masiva: la persona elegida pasa a ser la única responsable de cada tarea.
        foreach ($rows as $row) {
            taskRepository()->setAssignees((int)$row['id'], $rowProject($row), $assignee !== null ? [$assignee] : []);
        }
        activityRepository()->logByUser($userId, null, 'task.bulk_assign', 'Reasignó ' . count($rows) . ' tareas');
        appJson(['success' => true, 'updated' => count($rows), 'message' => 'Responsable actualizado.']);
    }

    $taskId = (int)($_POST['task_id'] ?? 0);
    $status = trim((string)($_POST['status'] ?? ''));
    $validStatuses = array_column(taskStatuses(), 'key');
    if ($taskId <= 0 || !in_array($status, $validStatuses, true)) {
        appJson(['error' => 'Tarea o estado no válido'], 422);
    }

    $stmt = getDB()->prepare('SELECT id, project_id, title FROM tasks WHERE id = ?');
    $stmt->execute([$taskId]);
    $task = $stmt->fetch(PDO::FETCH_ASSOC);
    $isGeneral = $task !== false && $task['project_id'] === null;
    if ($task === false || ($isGeneral ? $visibleGeneralIds([$task]) === [] : !in_array((int)$task['project_id'], $visibleIds, true))) {
        appJson(['error' => 'Tarea no encontrada'], 404);
    }
    if (!$isGeneral && !canEditProjectTasks((int)$task['project_id'], $userId, $role)) {
        appJson(['error' => 'No tienes permisos para cambiar esta tarea'], 403);
    }
    $taskProjectId = $isGeneral ? null : (int)$task['project_id'];

    taskRepository()->updateStatus($taskId, $taskProjectId, $status);

    activityRepository()->logByUser(
        $userId,
        $taskProjectId,
        'task.status_changed',
        'Cambió la tarea "' . $task['title'] . '" a ' . taskStatusLabel($status)
    );

    appJson([
        'success' => true,
        'task' => [
            'id' => $taskId,
            'status' => $status,
            'statusLabel' => taskStatusLabel($status),
        ],
    ]);
}

appMethod('GET');

// project_id = 'none' filtra las tareas sin proyecto
$filterNoProject = ($_GET['project_id'] ?? '') === 'none';
$filterProject = $filterNoProject ? 0 : (int)($_GET['project_id'] ?? 0);
$filterStatus = trim((string)($_GET['status'] ?? ''));
$filterPriority = trim((string)($_GET['priority'] ?? 'todas'));
$filterAssigned = trim((string)($_GET['assigned_to'] ?? 'todos'));
$search = trim((string)($_GET['search'] ?? ''));
$mine = ($_GET['mine'] ?? '') === '1';

$where = ["(t.project_id {$in} OR {$generalSql})"];
$params = $generalParams;
if ($filterNoProject) {
    $where[] = 't.project_id IS NULL';
} elseif ($filterProject > 0 && in_array($filterProject, $visibleIds, true)) {
    $where[] = 't.project_id = ?';
    $params[] = $filterProject;
}
if ($filterStatus !== '' && in_array($filterStatus, array_column(taskStatuses(), 'key'), true)) {
    $where[] = 't.status = ?';
    $params[] = $filterStatus;
}
if (in_array($filterPriority, ['baja', 'media', 'alta', 'urgente'], true)) {
    $where[] = 't.priority = ?';
    $params[] = $filterPriority;
}
if ($filterAssigned === 'sin_asignar') {
    $where[] = 'NOT EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id) AND (t.assigned_to IS NULL OR t.assigned_to = \'\')';
} elseif ($filterAssigned !== 'todos' && $filterAssigned !== '') {
    $where[] = 'EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?)';
    $params[] = (int)$filterAssigned;
}
if ($mine) {
    $where[] = 'EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?)';
    $params[] = $userId;
}
if ($search !== '') {
    $where[] = '(t.title LIKE ? OR t.description LIKE ? OR p.name LIKE ?)';
    $like = '%' . $search . '%';
    array_push($params, $like, $like, $like);
}

$where[] = \App\Repository\TaskRepository::clientFilterSql($role);
$whereSql = 'WHERE ' . implode(' AND ', $where);

$statusCounts = array_fill_keys(array_column(taskStatuses(), 'key'), 0);
$stmtCounts = getDB()->prepare("
    SELECT t.status, COUNT(*) total
    FROM tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    {$whereSql}
    GROUP BY t.status
");
$stmtCounts->execute($params);
foreach ($stmtCounts->fetchAll(PDO::FETCH_ASSOC) as $row) {
    if (isset($statusCounts[$row['status']])) $statusCounts[$row['status']] = (int)$row['total'];
}

$stmt = getDB()->prepare("
    SELECT t.id, t.title, t.description, t.status, t.priority, t.due_date, t.created_at, t.parent_task_id,
           t.assigned_user_id, t.sort_order, t.client_hidden,
           t.project_id, t.created_by, p.name AS project_name, p.color AS project_color,
           COALESCE(p.agency_id, t.agency_id) AS agency_id, a.name AS agency_name,
           u.name AS assignee_name, t.assigned_to
    FROM tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    INNER JOIN agencies a ON a.id = COALESCE(p.agency_id, t.agency_id)
    LEFT JOIN users u ON u.id = t.assigned_user_id
    {$whereSql}
    ORDER BY t.sort_order ASC, t.id ASC
    LIMIT 500
");
$stmt->execute($params);

$tasks = [];
$taskRows = $stmt->fetchAll(PDO::FETCH_ASSOC);
// Permisos de todos los proyectos del listado en 2 consultas (antes: 1-4 por cada tarea)
projectRepository()->primeAccessContexts(array_filter(array_column($taskRows, "project_id")), $userId, $role);
$assigneesByTask = taskRepository()->assigneesFor(array_column($taskRows, 'id'));
foreach ($taskRows as $task) {
    $assignees = $assigneesByTask[(int)$task['id']] ?? [];
    $isGeneral = $task['project_id'] === null;
    $tasks[] = [
        'id' => (int)$task['id'],
        'title' => $task['title'],
        'description' => $task['description'],
        'status' => $task['status'],
        'statusLabel' => taskStatusLabel($task['status']),
        'priority' => $task['priority'],
        'dueDate' => $task['due_date'],
        'createdAt' => $task['created_at'],
        'projectId' => $isGeneral ? null : (int)$task['project_id'],
        'projectName' => $isGeneral ? null : $task['project_name'],
        'projectColor' => $isGeneral ? '#94A3B8' : ($task['project_color'] ?: '#0E66FF'),
        'agencyId' => (int)$task['agency_id'],
        'agencyName' => $task['agency_name'],
        'assignee' => $assignees !== [] ? implode(', ', array_column($assignees, 'name')) : ($task['assignee_name'] ?: $task['assigned_to']),
        'assignedUserId' => $task['assigned_user_id'] !== null ? (int)$task['assigned_user_id'] : null,
        'assignees' => $assignees,
        'sortOrder' => (int)$task['sort_order'],
        'parentTaskId' => $task['parent_task_id'] !== null ? (int)$task['parent_task_id'] : null,
        'clientHidden' => (int)$task['client_hidden'] === 1,
        // Las tareas generales se listan solo si el usuario puede verlas, y quien las ve puede editarlas.
        'editable' => $isGeneral || canEditProjectTasks((int)$task['project_id'], $userId, $role),
    ];
}

$collaborators = getDB()->query("
    SELECT DISTINCT u.id, u.name
    FROM users u
    WHERE u.id IN (SELECT user_id FROM project_members WHERE project_id IN (SELECT id FROM projects WHERE id {$in}))
       OR u.id IN (SELECT user_id FROM projects WHERE id {$in})
    ORDER BY u.name ASC
")->fetchAll(PDO::FETCH_ASSOC);

appJson([
    'tasks' => $tasks,
    'statusCounts' => $statusCounts,
    'statuses' => array_map(static fn(array $status): array => [
        'key' => $status['key'],
        'label' => $status['label'],
        'kind' => $status['kind'],
    ], taskStatuses()),
    'collaborators' => array_map(static fn(array $user): array => ['id' => (int)$user['id'], 'name' => $user['name']], $collaborators),
    // Responsables posibles de una tarea sin proyecto
    'agencyMembers' => $role === 'cliente' ? [] : taskRepository()->agencyMembers($agencyId),
    'canCreateWithoutProject' => $role !== 'cliente' && $agencyId > 0,
    'projects' => array_values(array_map(static function (array $project): array {
        return [
            'id' => (int)$project['id'],
            'name' => $project['name'],
            'color' => $project['color'] ?: '#0E66FF',
        ];
    }, getDB()->query("SELECT id, name, color FROM projects WHERE id {$in} AND archived_at IS NULL ORDER BY name ASC")->fetchAll(PDO::FETCH_ASSOC))),
]);
