<?php

namespace App\Service;

use App\Repository\TaskRepository;
use App\Support\ApiException;
use App\Support\Format;
use DateTimeImmutable;
use DomainException;
use PDO;
use PDOException;
use Throwable;

/**
 * Contratos recurrentes (fee mensual, trimestral o anual).
 *
 * Generación de periodos:
 * - Cada periodo empieza el "día de cobro" (1-28, para que exista en todos los meses).
 * - Al vencer un periodo se inserta una fila en retainer_periods. Su clave única (retainer_id, period_start)
 *   es el candado: si dos procesos corren a la vez, solo uno logra insertar y solo ese factura.
 * - Después se emite la factura con InvoiceService (misma numeración, caja y notificaciones que una manual)
 *   y, si el contrato lo pide, se crean las tareas tipo del periodo en el proyecto.
 * - Si la factura falla, se borra la fila del periodo para que se reintente en la siguiente ejecución.
 * - Se ejecuta desde el cron (database/retainers.php) y, como respaldo, una vez al día al usar la app.
 */
final class RetainerService
{
    public const FREQUENCIES = [
        'monthly' => ['label' => 'Mensual', 'months' => 1],
        'quarterly' => ['label' => 'Trimestral', 'months' => 3],
        'yearly' => ['label' => 'Anual', 'months' => 12],
    ];

    /** Máximo de periodos atrasados que se generan por contrato en una ejecución. */
    public const MAX_CATCH_UP = 12;

    private const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

    public function __construct(
        private readonly PDO $db,
        private readonly InvoiceService $invoices,
        private readonly TaskRepository $tasks,
    ) {
    }

    // --- Fechas ----------------------------------------------------------------------------------

    /** Primer día de cobro igual o posterior a $date. */
    public static function firstBillingDate(string $date, int $billingDay): string
    {
        $base = new DateTimeImmutable($date);
        $candidate = $base->setDate((int)$base->format('Y'), (int)$base->format('n'), $billingDay);
        if ($candidate < $base) {
            $nextMonth = $base->modify('first day of next month');
            $candidate = $nextMonth->setDate((int)$nextMonth->format('Y'), (int)$nextMonth->format('n'), $billingDay);
        }

        return $candidate->format('Y-m-d');
    }

    /** Inicio del periodo siguiente a $periodStart. */
    public static function nextPeriodStart(string $periodStart, string $frequency, int $billingDay): string
    {
        $months = self::FREQUENCIES[$frequency]['months'] ?? 1;
        $first = (new DateTimeImmutable($periodStart))->modify('first day of this month')->modify('+' . $months . ' month');

        return $first->setDate((int)$first->format('Y'), (int)$first->format('n'), $billingDay)->format('Y-m-d');
    }

    public static function periodEnd(string $periodStart, string $frequency, int $billingDay): string
    {
        return (new DateTimeImmutable(self::nextPeriodStart($periodStart, $frequency, $billingDay)))->modify('-1 day')->format('Y-m-d');
    }

    public static function periodLabel(string $periodStart, string $frequency): string
    {
        $date = new DateTimeImmutable($periodStart);
        $month = self::MONTHS[(int)$date->format('n') - 1];
        if ($frequency === 'monthly') {
            return ucfirst($month) . ' ' . $date->format('Y');
        }
        $end = $date->modify('+' . (self::FREQUENCIES[$frequency]['months'] - 1) . ' month');
        $endLabel = self::MONTHS[(int)$end->format('n') - 1] . ' ' . $end->format('Y');

        return ucfirst($month) . ' ' . $date->format('Y') . ' – ' . $endLabel;
    }

    // --- Consultas -------------------------------------------------------------------------------

    /** @return array{retainers: array<int, array<string, mixed>>, mrr: array<string, float>} */
    public function list(int $agencyId): array
    {
        $stmt = $this->db->prepare('
            SELECT r.*, p.name AS project_name, p.color AS project_color, c.name AS company_name
            FROM retainers r
            LEFT JOIN projects p ON p.id = r.project_id
            LEFT JOIN crm_companies c ON c.id = r.crm_company_id
            WHERE r.agency_id = ?
            ORDER BY FIELD(r.status, \'active\', \'paused\', \'ended\'), r.next_run_date IS NULL, r.next_run_date, r.name
            LIMIT 500
        ');
        $stmt->execute([$agencyId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $tasksBy = [];
        $periodsBy = [];
        if ($rows !== []) {
            $ids = array_map(static fn(array $row): int => (int)$row['id'], $rows);
            $in = implode(',', array_fill(0, count($ids), '?'));
            $st = $this->db->prepare("SELECT * FROM retainer_tasks WHERE retainer_id IN ($in) ORDER BY sort_order, id");
            $st->execute($ids);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $task) {
                $tasksBy[(int)$task['retainer_id']][] = [
                    'title' => $task['title'],
                    'description' => $task['description'],
                    'priority' => $task['priority'],
                    'dueOffsetDays' => (int)$task['due_offset_days'],
                    'assignedUserId' => $task['assigned_user_id'] !== null ? (int)$task['assigned_user_id'] : null,
                ];
            }
            // Últimos periodos de cada contrato (los 12 más recientes).
            $st = $this->db->prepare("
                SELECT rp.*, i.invoice_number, i.status AS invoice_status, i.amount AS invoice_amount, i.paid_amount, i.currency AS invoice_currency
                FROM retainer_periods rp
                LEFT JOIN invoices i ON i.id = rp.invoice_id
                WHERE rp.retainer_id IN ($in)
                ORDER BY rp.period_start DESC
            ");
            $st->execute($ids);
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $period) {
                $rid = (int)$period['retainer_id'];
                if (count($periodsBy[$rid] ?? []) >= 12) {
                    continue;
                }
                $periodsBy[$rid][] = [
                    'id' => (int)$period['id'],
                    'periodStart' => $period['period_start'],
                    'periodEnd' => $period['period_end'],
                    'tasksCreated' => (int)$period['tasks_created'],
                    'automatic' => $period['generated_by'] === null,
                    'generatedAt' => $period['generated_at'],
                    'invoice' => $period['invoice_id'] !== null ? [
                        'id' => (int)$period['invoice_id'],
                        'number' => $period['invoice_number'],
                        'status' => $period['invoice_status'],
                        'amount' => (float)$period['invoice_amount'],
                        'paid' => (float)$period['paid_amount'],
                        'currency' => $period['invoice_currency'],
                    ] : null,
                ];
            }
        }

        $mrr = [];
        $retainers = [];
        foreach ($rows as $row) {
            $id = (int)$row['id'];
            $monthly = (float)$row['amount'] / (self::FREQUENCIES[$row['frequency']]['months'] ?? 1);
            if ($row['status'] === 'active') {
                $mrr[$row['currency']] = round(($mrr[$row['currency']] ?? 0) + $monthly, 2);
            }
            $periods = $periodsBy[$id] ?? [];
            $retainers[] = [
                'id' => $id,
                'name' => $row['name'],
                'clientName' => $row['client_name'] ?: $row['company_name'],
                'company' => $row['crm_company_id'] !== null ? ['id' => (int)$row['crm_company_id'], 'name' => $row['company_name']] : null,
                'project' => $row['project_id'] !== null ? ['id' => (int)$row['project_id'], 'name' => $row['project_name'], 'color' => $row['project_color'] ?: '#0E66FF'] : null,
                'amount' => (float)$row['amount'],
                'monthlyAmount' => round($monthly, 2),
                'currency' => $row['currency'],
                'frequency' => $row['frequency'],
                'billingDay' => (int)$row['billing_day'],
                'startDate' => $row['start_date'],
                'endDate' => $row['end_date'],
                'nextRunDate' => $row['next_run_date'],
                'nextPeriodLabel' => $row['next_run_date'] !== null ? self::periodLabel($row['next_run_date'], $row['frequency']) : null,
                'dueDays' => (int)$row['due_days'],
                'autoInvoice' => (bool)$row['auto_invoice'],
                'autoTasks' => (bool)$row['auto_tasks'],
                'scope' => $row['scope'],
                'status' => $row['status'],
                'tasks' => $tasksBy[$id] ?? [],
                'periods' => $periods,
                'periodsGenerated' => count($periods),
                'createdAt' => $row['created_at'],
            ];
        }

        return ['retainers' => $retainers, 'mrr' => $mrr];
    }

    // --- Gestión ---------------------------------------------------------------------------------

    /** @param array<string, mixed> $input */
    public function save(int $agencyId, int $userId, ?int $retainerId, array $input): int
    {
        $existing = $retainerId !== null ? $this->find($agencyId, $retainerId) : null;
        $hasPeriods = $existing !== null && $this->hasPeriods($retainerId);

        $name = trim((string)($input['name'] ?? ''));
        $clientName = trim((string)($input['client_name'] ?? ''));
        $companyId = (int)($input['crm_company_id'] ?? 0);
        $projectId = (int)($input['project_id'] ?? 0);
        $amount = (float)str_replace(',', '.', (string)($input['amount'] ?? '0'));
        $currency = strtoupper(trim((string)($input['currency'] ?? 'USD')));
        $frequency = (string)($input['frequency'] ?? 'monthly');
        $billingDay = (int)($input['billing_day'] ?? 1);
        $startDate = trim((string)($input['start_date'] ?? ''));
        $endDate = trim((string)($input['end_date'] ?? ''));
        $dueDays = (int)($input['due_days'] ?? 15);
        $autoInvoice = filter_var($input['auto_invoice'] ?? true, FILTER_VALIDATE_BOOLEAN);
        $autoTasks = filter_var($input['auto_tasks'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $scope = trim((string)($input['scope'] ?? ''));
        $tasks = $this->parseTasks($input['tasks'] ?? '[]', $agencyId);

        if ($name === '' || mb_strlen($name) > 150) {
            throw new DomainException('El nombre del contrato es obligatorio (máximo 150 caracteres).');
        }
        if (mb_strlen($clientName) > 150) {
            throw new DomainException('El nombre del cliente no debe superar los 150 caracteres.');
        }
        if ($amount <= 0 || $amount > 9999999999.99) {
            throw new DomainException('Indica un importe mayor que cero.');
        }
        if (!Format::isValidCurrency($currency)) {
            throw new DomainException('Moneda no válida.');
        }
        if (!isset(self::FREQUENCIES[$frequency])) {
            throw new DomainException('Frecuencia no válida.');
        }
        if ($billingDay < 1 || $billingDay > 28) {
            throw new DomainException('El día de cobro debe estar entre 1 y 28.');
        }
        if (!$this->isDate($startDate)) {
            throw new DomainException('Indica una fecha de inicio válida.');
        }
        if ($endDate !== '' && (!$this->isDate($endDate) || $endDate < $startDate)) {
            throw new DomainException('La fecha de fin debe ser posterior al inicio.');
        }
        if ($dueDays < 0 || $dueDays > 365) {
            throw new DomainException('Los días para pagar deben estar entre 0 y 365.');
        }
        if (mb_strlen($scope) > 5000) {
            throw new DomainException('El alcance es demasiado largo.');
        }
        if (!$autoInvoice && !$autoTasks) {
            throw new DomainException('Activa al menos la factura o las tareas automáticas.');
        }
        if ($companyId > 0 && !$this->belongs('crm_companies', $companyId, $agencyId)) {
            throw new DomainException('La empresa del CRM no es válida.');
        }
        if ($projectId > 0 && !$this->belongs('projects', $projectId, $agencyId)) {
            throw new DomainException('El proyecto no pertenece a tu agencia.');
        }
        if ($autoTasks && ($projectId <= 0 || $tasks === [])) {
            throw new DomainException('Para crear tareas automáticas elige un proyecto y añade al menos una tarea.');
        }

        // Una vez generado algún periodo, el calendario de cobro queda fijo (no se reescribe la historia).
        if ($hasPeriods) {
            $frequency = $existing['frequency'];
            $billingDay = (int)$existing['billing_day'];
            $startDate = $existing['start_date'];
            $nextRun = $existing['next_run_date'];
        } else {
            $nextRun = self::firstBillingDate($startDate, $billingDay);
        }
        if ($endDate !== '' && $nextRun !== null && $nextRun > $endDate) {
            $nextRun = null;
        }

        $values = [
            $name, $clientName !== '' ? $clientName : null, $companyId > 0 ? $companyId : null, $projectId > 0 ? $projectId : null,
            round($amount, 2), $currency, $frequency, $billingDay, $startDate, $endDate !== '' ? $endDate : null, $nextRun,
            $dueDays, $autoInvoice ? 1 : 0, $autoTasks ? 1 : 0, $scope !== '' ? $scope : null,
        ];

        $this->db->beginTransaction();
        try {
            if ($existing === null) {
                $this->db->prepare('
                    INSERT INTO retainers (name, client_name, crm_company_id, project_id, amount, currency, frequency, billing_day, start_date, end_date, next_run_date,
                                           due_days, auto_invoice, auto_tasks, scope, agency_id, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ')->execute([...$values, $agencyId, $userId]);
                $retainerId = (int)$this->db->lastInsertId();
            } else {
                $this->db->prepare('
                    UPDATE retainers SET name = ?, client_name = ?, crm_company_id = ?, project_id = ?, amount = ?, currency = ?, frequency = ?, billing_day = ?,
                           start_date = ?, end_date = ?, next_run_date = ?, due_days = ?, auto_invoice = ?, auto_tasks = ?, scope = ?
                    WHERE id = ? AND agency_id = ?
                ')->execute([...$values, $retainerId, $agencyId]);
                if ($existing['status'] === 'ended' && $nextRun !== null) {
                    $this->db->prepare("UPDATE retainers SET status = 'active' WHERE id = ?")->execute([$retainerId]);
                }
            }

            $this->db->prepare('DELETE FROM retainer_tasks WHERE retainer_id = ?')->execute([$retainerId]);
            $insert = $this->db->prepare('
                INSERT INTO retainer_tasks (retainer_id, title, description, priority, due_offset_days, assigned_user_id, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            ');
            foreach ($tasks as $index => $task) {
                $insert->execute([$retainerId, $task['title'], $task['description'], $task['priority'], $task['due_offset_days'], $task['assigned_user_id'], $index]);
            }
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return $retainerId;
    }

    public function setStatus(int $agencyId, int $retainerId, string $status): void
    {
        $retainer = $this->find($agencyId, $retainerId);
        if (!in_array($status, ['active', 'paused', 'ended'], true)) {
            throw new DomainException('Estado no válido.');
        }

        $nextRun = $retainer['next_run_date'];
        if ($status === 'active') {
            // Al reanudar no se cobran los periodos en los que estuvo en pausa: se sigue desde hoy.
            $base = $nextRun ?? self::firstBillingDate($retainer['start_date'], (int)$retainer['billing_day']);
            $todayStart = self::firstBillingDate(date('Y-m-d'), (int)$retainer['billing_day']);
            if ($retainer['status'] !== 'active' && $base < $todayStart && $this->hasPeriods($retainerId)) {
                $base = $todayStart;
            }
            $nextRun = $base;
            if ($retainer['end_date'] !== null && $nextRun > $retainer['end_date']) {
                throw new DomainException('El contrato ya terminó: amplía la fecha de fin para reactivarlo.');
            }
        }
        if ($status === 'ended') {
            $nextRun = null;
        }
        $this->db->prepare('UPDATE retainers SET status = ?, next_run_date = ? WHERE id = ? AND agency_id = ?')
            ->execute([$status, $nextRun, $retainerId, $agencyId]);
    }

    public function delete(int $agencyId, int $retainerId): void
    {
        $this->find($agencyId, $retainerId);
        // Las facturas ya emitidas se conservan: solo se elimina el contrato y su historial de periodos.
        $this->db->prepare('DELETE FROM retainers WHERE id = ? AND agency_id = ?')->execute([$retainerId, $agencyId]);
    }

    // --- Generación ------------------------------------------------------------------------------

    /**
     * Genera los periodos vencidos (hasta hoy) de los contratos activos.
     *
     * @return array{periods: int, invoices: int, tasks: int, errors: string[]}
     */
    public function runDue(?int $agencyId = null, ?string $today = null, ?int $triggeredBy = null): array
    {
        $today ??= date('Y-m-d');
        $sql = "SELECT id FROM retainers WHERE status = 'active' AND next_run_date IS NOT NULL AND next_run_date <= ?";
        $params = [$today];
        if ($agencyId !== null) {
            $sql .= ' AND agency_id = ?';
            $params[] = $agencyId;
        }
        $stmt = $this->db->prepare($sql . ' ORDER BY next_run_date LIMIT 500');
        $stmt->execute($params);

        $result = ['periods' => 0, 'invoices' => 0, 'tasks' => 0, 'errors' => []];
        foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $partial = $this->generateDue((int)$id, $today, $triggeredBy);
            foreach (['periods', 'invoices', 'tasks'] as $key) {
                $result[$key] += $partial[$key];
            }
            array_push($result['errors'], ...$partial['errors']);
        }

        return $result;
    }

    /** Hay periodos pendientes de generar en la agencia (consulta indexada y barata). */
    public function hasDue(int $agencyId, ?string $today = null): bool
    {
        $stmt = $this->db->prepare("SELECT 1 FROM retainers WHERE agency_id = ? AND status = 'active' AND next_run_date IS NOT NULL AND next_run_date <= ? LIMIT 1");
        $stmt->execute([$agencyId, $today ?? date('Y-m-d')]);

        return (bool)$stmt->fetchColumn();
    }

    /** @return array{periods: int, invoices: int, tasks: int, errors: string[]} */
    public function generateDue(int $retainerId, string $today, ?int $triggeredBy = null): array
    {
        $result = ['periods' => 0, 'invoices' => 0, 'tasks' => 0, 'errors' => []];

        for ($i = 0; $i < self::MAX_CATCH_UP; $i++) {
            $stmt = $this->db->prepare('SELECT * FROM retainers WHERE id = ?');
            $stmt->execute([$retainerId]);
            $retainer = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($retainer === false || $retainer['status'] !== 'active' || $retainer['next_run_date'] === null || $retainer['next_run_date'] > $today) {
                break;
            }

            $periodStart = (string)$retainer['next_run_date'];
            $frequency = (string)$retainer['frequency'];
            $billingDay = (int)$retainer['billing_day'];
            if ($retainer['end_date'] !== null && $periodStart > $retainer['end_date']) {
                $this->db->prepare("UPDATE retainers SET status = 'ended', next_run_date = NULL WHERE id = ? AND next_run_date = ?")->execute([$retainerId, $periodStart]);
                break;
            }
            $periodEnd = self::periodEnd($periodStart, $frequency, $billingDay);
            $next = self::nextPeriodStart($periodStart, $frequency, $billingDay);
            if ($retainer['end_date'] !== null && $next > $retainer['end_date']) {
                $next = null;
            }

            // Candado: solo un proceso consigue registrar este periodo.
            try {
                $this->db->prepare('INSERT INTO retainer_periods (retainer_id, period_start, period_end, generated_by) VALUES (?, ?, ?, ?)')
                    ->execute([$retainerId, $periodStart, $periodEnd, $triggeredBy]);
                $periodId = (int)$this->db->lastInsertId();
            } catch (PDOException $e) {
                if (($e->errorInfo[1] ?? null) !== 1062) {
                    throw $e;
                }
                // Ya generado por otra ejecución: solo avanzar el calendario.
                $this->advance($retainerId, $periodStart, $next);
                continue;
            }

            $agencyId = (int)$retainer['agency_id'];
            $actorId = $this->actorFor($retainer);
            $label = self::periodLabel($periodStart, $frequency);
            $invoiceId = null;

            if ((bool)$retainer['auto_invoice']) {
                if ($actorId === null) {
                    $this->db->prepare('DELETE FROM retainer_periods WHERE id = ?')->execute([$periodId]);
                    $result['errors'][] = 'Contrato #' . $retainerId . ': la agencia no tiene un administrador para emitir la factura.';
                    break;
                }
                try {
                    $invoice = $this->invoices->create($agencyId, $actorId, $retainer['project_id'] !== null ? (int)$retainer['project_id'] : null, [
                        'concept' => mb_substr($retainer['name'] . ' · ' . $label, 0, 255),
                        'amount' => (string)$retainer['amount'],
                        'currency' => $retainer['currency'],
                        'client_name' => $retainer['client_name'] ?? $this->companyName($retainer['crm_company_id']),
                        'due_date' => (new DateTimeImmutable($periodStart))->modify('+' . (int)$retainer['due_days'] . ' day')->format('Y-m-d'),
                        'status' => 'pendiente',
                        'notes' => 'Generada automáticamente por el contrato recurrente "' . $retainer['name'] . '" (periodo ' . $periodStart . ' a ' . $periodEnd . ').',
                    ], 'Contrato recurrente', 'billing');
                    $invoiceId = (int)$invoice['id'];
                    $result['invoices']++;
                } catch (Throwable $e) {
                    // Sin factura no hay periodo: se reintentará en la próxima ejecución.
                    $this->db->prepare('DELETE FROM retainer_periods WHERE id = ?')->execute([$periodId]);
                    $result['errors'][] = 'Contrato #' . $retainerId . ' (' . $label . '): ' . $e->getMessage();
                    error_log('retainers: ' . $e->getMessage());
                    break;
                }
            }

            $tasksCreated = (bool)$retainer['auto_tasks'] ? $this->createPeriodTasks($retainer, $periodStart, $label) : 0;
            $result['tasks'] += $tasksCreated;

            $this->db->prepare('UPDATE retainer_periods SET invoice_id = ?, tasks_created = ? WHERE id = ?')->execute([$invoiceId, $tasksCreated, $periodId]);
            $this->advance($retainerId, $periodStart, $next);
            $result['periods']++;
        }

        return $result;
    }

    // ---------------------------------------------------------------------------------------------

    private function advance(int $retainerId, string $from, ?string $next): void
    {
        $this->db->prepare('UPDATE retainers SET next_run_date = ?, status = IF(? IS NULL, \'ended\', status) WHERE id = ? AND next_run_date = ?')
            ->execute([$next, $next, $retainerId, $from]);
    }

    private function createPeriodTasks(array $retainer, string $periodStart, string $label): int
    {
        if ($retainer['project_id'] === null) {
            return 0;
        }
        $projectId = (int)$retainer['project_id'];
        $stmt = $this->db->prepare('SELECT 1 FROM projects WHERE id = ? AND archived_at IS NULL');
        $stmt->execute([$projectId]);
        if (!$stmt->fetchColumn()) {
            return 0;
        }

        $stmt = $this->db->prepare('
            SELECT rt.*, (SELECT 1 FROM users u WHERE u.id = rt.assigned_user_id AND u.agency_id = ?) AS assignee_ok
            FROM retainer_tasks rt WHERE rt.retainer_id = ? ORDER BY rt.sort_order, rt.id
        ');
        $stmt->execute([(int)$retainer['agency_id'], (int)$retainer['id']]);
        $count = 0;
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $task) {
            $due = (new DateTimeImmutable($periodStart))->modify('+' . (int)$task['due_offset_days'] . ' day')->format('Y-m-d');
            $this->tasks->create(
                $projectId,
                mb_substr($task['title'] . ' · ' . $label, 0, 200),
                (string)($task['description'] ?? ''),
                in_array($task['priority'], ['baja', 'media', 'alta', 'urgente'], true) ? $task['priority'] : 'media',
                $task['assignee_ok'] ? (int)$task['assigned_user_id'] : null,
                $due,
                null,
                $periodStart
            );
            $count++;
        }

        return $count;
    }

    /** Usuario que firma la factura automática: el creador del contrato o, si ya no está, un admin de la agencia. */
    private function actorFor(array $retainer): ?int
    {
        if ($retainer['created_by'] !== null) {
            $stmt = $this->db->prepare('SELECT id FROM users WHERE id = ? AND agency_id = ?');
            $stmt->execute([(int)$retainer['created_by'], (int)$retainer['agency_id']]);
            if ($stmt->fetchColumn()) {
                return (int)$retainer['created_by'];
            }
        }
        $stmt = $this->db->prepare("SELECT id FROM users WHERE agency_id = ? AND role = 'admin' ORDER BY id LIMIT 1");
        $stmt->execute([(int)$retainer['agency_id']]);
        $id = $stmt->fetchColumn();

        return $id !== false ? (int)$id : null;
    }

    private function companyName(mixed $companyId): ?string
    {
        if ($companyId === null) {
            return null;
        }
        $stmt = $this->db->prepare('SELECT name FROM crm_companies WHERE id = ?');
        $stmt->execute([(int)$companyId]);
        $name = $stmt->fetchColumn();

        return $name !== false ? (string)$name : null;
    }

    private function find(int $agencyId, int $retainerId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM retainers WHERE id = ? AND agency_id = ?');
        $stmt->execute([$retainerId, $agencyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row === false) {
            throw new ApiException(404, 'retainer_not_found', 'Contrato no encontrado.');
        }

        return $row;
    }

    private function hasPeriods(?int $retainerId): bool
    {
        if ($retainerId === null) {
            return false;
        }
        $stmt = $this->db->prepare('SELECT 1 FROM retainer_periods WHERE retainer_id = ? LIMIT 1');
        $stmt->execute([$retainerId]);

        return (bool)$stmt->fetchColumn();
    }

    private function belongs(string $table, int $id, int $agencyId): bool
    {
        $stmt = $this->db->prepare("SELECT 1 FROM {$table} WHERE id = ? AND agency_id = ?");
        $stmt->execute([$id, $agencyId]);

        return (bool)$stmt->fetchColumn();
    }

    private function isDate(string $value): bool
    {
        $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);

        return $date !== false && $date->format('Y-m-d') === $value;
    }

    /** @return array<int, array{title: string, description: ?string, priority: string, due_offset_days: int, assigned_user_id: ?int}> */
    private function parseTasks(mixed $raw, int $agencyId): array
    {
        $list = is_array($raw) ? $raw : json_decode((string)$raw, true);
        if (!is_array($list)) {
            throw new DomainException('Las tareas del contrato no tienen un formato válido.');
        }
        if (count($list) > 30) {
            throw new DomainException('Un contrato admite como máximo 30 tareas por periodo.');
        }
        $tasks = [];
        foreach ($list as $item) {
            if (!is_array($item)) {
                continue;
            }
            $title = trim((string)($item['title'] ?? ''));
            if ($title === '') {
                continue;
            }
            $assigned = (int)($item['assignedUserId'] ?? $item['assigned_user_id'] ?? 0);
            if ($assigned > 0) {
                $stmt = $this->db->prepare('SELECT 1 FROM users WHERE id = ? AND agency_id = ?');
                $stmt->execute([$assigned, $agencyId]);
                if (!$stmt->fetchColumn()) {
                    $assigned = 0;
                }
            }
            $priority = (string)($item['priority'] ?? 'media');
            $tasks[] = [
                'title' => mb_substr($title, 0, 150),
                'description' => trim((string)($item['description'] ?? '')) ?: null,
                'priority' => in_array($priority, ['baja', 'media', 'alta', 'urgente'], true) ? $priority : 'media',
                'due_offset_days' => max(0, min(365, (int)($item['dueOffsetDays'] ?? $item['due_offset_days'] ?? 0))),
                'assigned_user_id' => $assigned > 0 ? $assigned : null,
            ];
        }

        return $tasks;
    }
}
