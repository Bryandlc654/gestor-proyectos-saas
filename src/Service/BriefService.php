<?php

namespace App\Service;

use App\Repository\CrmRepository;
use App\Support\ApiException;
use DomainException;
use PDO;
use Throwable;

/**
 * Formularios públicos de brief/solicitud.
 *
 * - Cada formulario tiene un enlace secreto (/app/brief/{token}) y preguntas configurables.
 * - Las respuestas guardan una copia de las preguntas tal como estaban (si el formulario cambia después,
 *   la respuesta sigue siendo legible).
 * - Anti-spam en el envío público: campo trampa, tiempo mínimo de llenado (lo controla el endpoint),
 *   límite por IP y por formulario.
 * - Opcionalmente crea empresa, contacto y negocio en el CRM y avisa al responsable.
 */
final class BriefService
{
    public const FIELD_TYPES = [
        'text' => 'Texto corto',
        'textarea' => 'Texto largo',
        'select' => 'Opción única',
        'multiselect' => 'Varias opciones',
        'number' => 'Número',
        'date' => 'Fecha',
        'url' => 'Enlace',
    ];

    public const MAX_FIELDS = 40;
    public const MAX_PER_IP_HOUR = 5;
    public const MAX_PER_FORM_DAY = 300;

    public function __construct(
        private readonly PDO $db,
        private readonly CrmRepository $crm,
        private readonly ?NotificationService $notifications = null,
    ) {
    }

    /** Preguntas sugeridas para un formulario nuevo. */
    public static function defaultFields(): array
    {
        return [
            ['id' => 'servicio', 'label' => '¿Qué servicio necesitas?', 'type' => 'multiselect', 'required' => true, 'options' => ['Sitio web', 'Redes sociales', 'Branding', 'Publicidad digital', 'SEO', 'Otro']],
            ['id' => 'objetivo', 'label' => '¿Cuál es el objetivo principal del proyecto?', 'type' => 'textarea', 'required' => true, 'options' => []],
            ['id' => 'presupuesto', 'label' => 'Presupuesto aproximado', 'type' => 'select', 'required' => false, 'options' => ['Menos de 500 USD', '500 - 2.000 USD', '2.000 - 5.000 USD', 'Más de 5.000 USD']],
            ['id' => 'fecha', 'label' => '¿Para cuándo lo necesitas?', 'type' => 'date', 'required' => false, 'options' => []],
            ['id' => 'referencias', 'label' => 'Referencias o sitio actual', 'type' => 'url', 'required' => false, 'options' => []],
        ];
    }

    // --- Gestión (equipo) ------------------------------------------------------------------------

    /** @return array<int, array<string, mixed>> */
    public function forms(int $agencyId): array
    {
        $stmt = $this->db->prepare('
            SELECT f.*, u.name AS owner_name,
                   (SELECT COUNT(*) FROM brief_submissions s WHERE s.form_id = f.id AND s.status = \'new\') AS new_count
            FROM brief_forms f
            LEFT JOIN users u ON u.id = f.owner_id
            WHERE f.agency_id = ?
            ORDER BY f.is_active DESC, f.updated_at DESC
        ');
        $stmt->execute([$agencyId]);

        return array_map(fn(array $row): array => $this->presentForm($row), $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @param array<string, mixed> $input */
    public function saveForm(int $agencyId, int $userId, ?int $formId, array $input): int
    {
        $title = trim((string)($input['title'] ?? ''));
        $intro = trim((string)($input['intro'] ?? ''));
        $success = trim((string)($input['success_message'] ?? ''));
        $ownerId = (int)($input['owner_id'] ?? 0);
        $createDeal = filter_var($input['create_deal'] ?? true, FILTER_VALIDATE_BOOLEAN);
        $active = filter_var($input['is_active'] ?? true, FILTER_VALIDATE_BOOLEAN);
        $fields = $this->normalizeFields($input['fields'] ?? '[]');

        if ($title === '' || mb_strlen($title) > 150) {
            throw new DomainException('El título del formulario es obligatorio (máximo 150 caracteres).');
        }
        if (mb_strlen($intro) > 5000 || mb_strlen($success) > 500) {
            throw new DomainException('La introducción o el mensaje final son demasiado largos.');
        }
        if ($ownerId > 0) {
            $stmt = $this->db->prepare("SELECT 1 FROM users WHERE id = ? AND agency_id = ? AND role <> 'cliente'");
            $stmt->execute([$ownerId, $agencyId]);
            if (!$stmt->fetchColumn()) {
                throw new DomainException('El responsable no pertenece a tu agencia.');
            }
        }

        $values = [$title, $intro !== '' ? $intro : null, json_encode($fields, JSON_UNESCAPED_UNICODE), $success !== '' ? $success : null, $createDeal ? 1 : 0, $ownerId > 0 ? $ownerId : null, $active ? 1 : 0];
        if ($formId === null) {
            $this->db->prepare('
                INSERT INTO brief_forms (title, intro, fields, success_message, create_deal, owner_id, is_active, agency_id, public_token, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ')->execute([...$values, $agencyId, bin2hex(random_bytes(16)), $userId]);

            return (int)$this->db->lastInsertId();
        }

        $this->findForm($agencyId, $formId);
        $this->db->prepare('
            UPDATE brief_forms SET title = ?, intro = ?, fields = ?, success_message = ?, create_deal = ?, owner_id = ?, is_active = ?
            WHERE id = ? AND agency_id = ?
        ')->execute([...$values, $formId, $agencyId]);

        return $formId;
    }

    /** Genera un enlace nuevo: el anterior deja de funcionar (útil si se filtró). */
    public function regenerateToken(int $agencyId, int $formId): void
    {
        $this->findForm($agencyId, $formId);
        $this->db->prepare('UPDATE brief_forms SET public_token = ? WHERE id = ? AND agency_id = ?')
            ->execute([bin2hex(random_bytes(16)), $formId, $agencyId]);
    }

    public function deleteForm(int $agencyId, int $formId): void
    {
        $this->findForm($agencyId, $formId);
        $this->db->prepare('DELETE FROM brief_forms WHERE id = ? AND agency_id = ?')->execute([$formId, $agencyId]);
    }

    /** @return array<int, array<string, mixed>> */
    public function submissions(int $agencyId, ?int $formId, string $status, int $limit = 300): array
    {
        $sql = '
            SELECT s.*, f.title AS form_title, d.title AS deal_title, d.stage AS deal_stage
            FROM brief_submissions s
            INNER JOIN brief_forms f ON f.id = s.form_id
            LEFT JOIN crm_deals d ON d.id = s.deal_id
            WHERE s.agency_id = ?';
        $params = [$agencyId];
        if ($formId !== null) {
            $sql .= ' AND s.form_id = ?';
            $params[] = $formId;
        }
        if ($status === 'open') {
            $sql .= " AND s.status IN ('new', 'reviewed')";
        } elseif (in_array($status, ['new', 'reviewed', 'converted', 'archived'], true)) {
            $sql .= ' AND s.status = ?';
            $params[] = $status;
        }
        $sql .= ' ORDER BY s.id DESC LIMIT ' . max(1, min(1000, $limit));
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'formId' => (int)$row['form_id'],
            'formTitle' => $row['form_title'],
            'name' => $row['name'],
            'email' => $row['email'],
            'company' => $row['company'],
            'phone' => $row['phone'],
            'answers' => json_decode((string)$row['answers'], true) ?: [],
            'status' => $row['status'],
            'deal' => $row['deal_id'] !== null ? ['id' => (int)$row['deal_id'], 'title' => $row['deal_title'], 'stage' => $row['deal_stage']] : null,
            'createdAt' => $row['created_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function setSubmissionStatus(int $agencyId, int $submissionId, string $status): void
    {
        if (!in_array($status, ['new', 'reviewed', 'archived'], true)) {
            throw new DomainException('Estado no válido.');
        }
        $this->findSubmission($agencyId, $submissionId);
        $this->db->prepare("UPDATE brief_submissions SET status = IF(deal_id IS NOT NULL AND ? <> 'archived', 'converted', ?) WHERE id = ? AND agency_id = ?")
            ->execute([$status, $status, $submissionId, $agencyId]);
    }

    public function deleteSubmission(int $agencyId, int $submissionId): void
    {
        $this->findSubmission($agencyId, $submissionId);
        $this->db->prepare('DELETE FROM brief_submissions WHERE id = ? AND agency_id = ?')->execute([$submissionId, $agencyId]);
    }

    /** Crea empresa, contacto y negocio en el CRM a partir de una respuesta. Devuelve el id del negocio. */
    public function convertToDeal(int $agencyId, int $submissionId, ?int $actorId = null): int
    {
        $submission = $this->findSubmission($agencyId, $submissionId);
        if ($submission['deal_id'] !== null) {
            return (int)$submission['deal_id'];
        }
        $form = $this->findForm($agencyId, (int)$submission['form_id']);
        $actorId ??= $this->actorFor($agencyId, $form['owner_id'] !== null ? (int)$form['owner_id'] : null);
        if ($actorId === null) {
            throw new DomainException('La agencia no tiene un usuario para registrar el negocio.');
        }

        $this->db->beginTransaction();
        try {
            $companyId = null;
            $companyName = trim((string)($submission['company'] ?? ''));
            if ($companyName !== '') {
                $stmt = $this->db->prepare('SELECT id FROM crm_companies WHERE agency_id = ? AND name = ? LIMIT 1');
                $stmt->execute([$agencyId, $companyName]);
                $companyId = $stmt->fetchColumn() ?: null;
                if ($companyId === null) {
                    $companyId = $this->crm->createCompany($agencyId, [
                        'name' => mb_substr($companyName, 0, 150), 'industry' => null, 'website' => null,
                        'phone' => $submission['phone'], 'email' => $submission['email'], 'address' => null,
                        'notes' => 'Creada desde el brief "' . $form['title'] . '".',
                    ], $actorId);
                }
            }

            $stmt = $this->db->prepare('SELECT id FROM crm_contacts WHERE agency_id = ? AND email = ? LIMIT 1');
            $stmt->execute([$agencyId, $submission['email']]);
            $contactId = $stmt->fetchColumn() ?: null;
            if ($contactId === null) {
                $contactId = $this->crm->createContact($agencyId, [
                    'company_id' => $companyId !== null ? (int)$companyId : null,
                    'name' => mb_substr((string)$submission['name'], 0, 100), 'role' => null,
                    'email' => $submission['email'], 'phone' => $submission['phone'], 'notes' => null,
                ]);
            }

            $dealId = $this->crm->createDeal($agencyId, [
                'company_id' => $companyId !== null ? (int)$companyId : null,
                'contact_id' => (int)$contactId,
                'title' => mb_substr('Brief: ' . ($companyName !== '' ? $companyName : $submission['name']), 0, 150),
                'description' => $this->answersAsText(json_decode((string)$submission['answers'], true) ?: []),
                'stage' => 'nuevo',
                'value' => 0,
                'currency' => 'USD',
                'expected_close' => null,
                'owner_id' => $form['owner_id'] !== null ? (int)$form['owner_id'] : null,
                'source' => mb_substr('Formulario: ' . $form['title'], 0, 60),
                'lost_reason' => null,
            ], $actorId);

            $this->db->prepare("UPDATE brief_submissions SET deal_id = ?, status = 'converted' WHERE id = ?")->execute([$dealId, $submissionId]);
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        return $dealId;
    }

    // --- Público ---------------------------------------------------------------------------------

    /** Formulario activo por su token, o null. */
    public function publicForm(string $token): ?array
    {
        if (!preg_match('/^[a-f0-9]{32}$/', $token)) {
            return null;
        }
        $stmt = $this->db->prepare('
            SELECT f.*, a.name AS agency_name, a.logo AS agency_logo
            FROM brief_forms f INNER JOIN agencies a ON a.id = f.agency_id
            WHERE f.public_token = ? AND f.is_active = 1
        ');
        $stmt->execute([$token]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row === false ? null : $row;
    }

    /**
     * Registra una respuesta pública. Devuelve el mensaje de agradecimiento.
     *
     * @param array<string, mixed> $input
     */
    public function submit(array $form, array $input, string $ip, string $userAgent): string
    {
        $stmt = $this->db->prepare('SELECT COUNT(*) FROM brief_submissions WHERE ip = ? AND created_at > (NOW() - INTERVAL 1 HOUR)');
        $stmt->execute([$ip]);
        if ((int)$stmt->fetchColumn() >= self::MAX_PER_IP_HOUR) {
            throw new ApiException(429, 'brief_rate_limited', 'Recibimos varios envíos desde tu conexión. Inténtalo de nuevo más tarde.');
        }
        $stmt = $this->db->prepare('SELECT COUNT(*) FROM brief_submissions WHERE form_id = ? AND created_at > (NOW() - INTERVAL 1 DAY)');
        $stmt->execute([(int)$form['id']]);
        if ((int)$stmt->fetchColumn() >= self::MAX_PER_FORM_DAY) {
            throw new ApiException(429, 'brief_rate_limited', 'El formulario recibió demasiadas respuestas hoy. Inténtalo mañana.');
        }

        $name = trim((string)($input['name'] ?? ''));
        $email = trim((string)($input['email'] ?? ''));
        $company = trim((string)($input['company'] ?? ''));
        $phone = trim((string)($input['phone'] ?? ''));
        if ($name === '' || mb_strlen($name) > 150) {
            throw new DomainException('Escribe tu nombre.');
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 150) {
            throw new DomainException('Escribe un correo electrónico válido.');
        }
        if (mb_strlen($company) > 150 || mb_strlen($phone) > 40) {
            throw new DomainException('La empresa o el teléfono son demasiado largos.');
        }

        $rawAnswers = $input['answers'] ?? [];
        if (is_string($rawAnswers)) {
            $rawAnswers = json_decode($rawAnswers, true) ?: [];
        }
        $answers = [];
        foreach (json_decode((string)$form['fields'], true) ?: [] as $field) {
            $value = $rawAnswers[$field['id']] ?? null;
            $value = $this->validateAnswer($field, $value);
            $answers[] = ['id' => $field['id'], 'label' => $field['label'], 'type' => $field['type'], 'value' => $value];
        }

        $agencyId = (int)$form['agency_id'];
        $this->db->prepare('
            INSERT INTO brief_submissions (form_id, agency_id, name, email, company, phone, answers, ip, user_agent)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ')->execute([
            (int)$form['id'], $agencyId, $name, $email, $company !== '' ? $company : null, $phone !== '' ? $phone : null,
            json_encode($answers, JSON_UNESCAPED_UNICODE), mb_substr($ip, 0, 45) ?: null, mb_substr($userAgent, 0, 255) ?: null,
        ]);
        $submissionId = (int)$this->db->lastInsertId();
        $this->db->prepare('UPDATE brief_forms SET submissions_count = submissions_count + 1 WHERE id = ?')->execute([(int)$form['id']]);

        if ((bool)$form['create_deal']) {
            try {
                $this->convertToDeal($agencyId, $submissionId);
            } catch (Throwable $e) {
                // La respuesta ya está guardada: el equipo puede crear el negocio a mano.
                error_log('brief -> crm: ' . $e->getMessage());
            }
        }

        if ($this->notifications !== null) {
            $title = 'Nuevo brief recibido';
            $message = $name . ($company !== '' ? ' (' . $company . ')' : '') . ' respondió "' . $form['title'] . '".';
            if ($form['owner_id'] !== null) {
                $this->notifications->notifyUser((int)$form['owner_id'], $agencyId, 'brief.received', $title, $message, '/app/briefs', true);
            } else {
                $this->notifications->notifyAgencyAdmins($agencyId, 'brief.received', $title, $message, '/app/briefs', true);
            }
        }

        return (string)($form['success_message'] ?: '¡Gracias! Recibimos tu información y te contactaremos pronto.');
    }

    // ---------------------------------------------------------------------------------------------

    private function validateAnswer(array $field, mixed $value): string|array|null
    {
        $label = $field['label'];
        $required = (bool)$field['required'];
        if ($field['type'] === 'multiselect') {
            $list = is_array($value) ? array_values(array_intersect(array_map('strval', $value), $field['options'])) : [];
            if ($required && $list === []) {
                throw new DomainException('Responde: ' . $label);
            }
            return $list;
        }

        $value = is_scalar($value) ? trim((string)$value) : '';
        if ($value === '') {
            if ($required) {
                throw new DomainException('Responde: ' . $label);
            }
            return null;
        }
        $max = $field['type'] === 'textarea' ? 10000 : 1000;
        if (mb_strlen($value) > $max) {
            throw new DomainException('La respuesta a "' . $label . '" es demasiado larga.');
        }
        switch ($field['type']) {
            case 'select':
                if (!in_array($value, $field['options'], true)) {
                    throw new DomainException('Elige una opción válida en: ' . $label);
                }
                break;
            case 'number':
                if (!is_numeric(str_replace(',', '.', $value))) {
                    throw new DomainException('Escribe un número en: ' . $label);
                }
                break;
            case 'date':
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
                    throw new DomainException('Escribe una fecha válida en: ' . $label);
                }
                break;
            case 'url':
                if (!preg_match('~^[a-z][a-z0-9+.-]*://~i', $value)) {
                    $value = 'https://' . $value;
                }
                if (!\App\Security\UrlValidator::isSafe($value)) {
                    throw new DomainException('Escribe un enlace válido en: ' . $label);
                }
                break;
        }

        return $value;
    }

    /** @return array<int, array{id: string, label: string, type: string, required: bool, options: string[]}> */
    private function normalizeFields(mixed $raw): array
    {
        $list = is_array($raw) ? $raw : json_decode((string)$raw, true);
        if (!is_array($list)) {
            throw new DomainException('Las preguntas no tienen un formato válido.');
        }
        if (count($list) > self::MAX_FIELDS) {
            throw new DomainException('Un formulario admite como máximo ' . self::MAX_FIELDS . ' preguntas.');
        }
        $fields = [];
        $used = [];
        foreach ($list as $item) {
            if (!is_array($item)) {
                continue;
            }
            $label = trim((string)($item['label'] ?? ''));
            if ($label === '') {
                continue;
            }
            $type = (string)($item['type'] ?? 'text');
            if (!isset(self::FIELD_TYPES[$type])) {
                $type = 'text';
            }
            $options = [];
            if (in_array($type, ['select', 'multiselect'], true)) {
                foreach ((array)($item['options'] ?? []) as $option) {
                    $option = trim((string)$option);
                    if ($option !== '' && !in_array($option, $options, true)) {
                        $options[] = mb_substr($option, 0, 100);
                    }
                }
                $options = array_slice($options, 0, 30);
                if ($options === []) {
                    throw new DomainException('La pregunta "' . $label . '" necesita al menos una opción.');
                }
            }
            $id = preg_replace('/[^a-z0-9_]/', '', strtolower((string)($item['id'] ?? ''))) ?: 'q' . (count($fields) + 1);
            while (isset($used[$id])) {
                $id .= '_' . (count($fields) + 1);
            }
            $used[$id] = true;
            $fields[] = [
                'id' => mb_substr($id, 0, 40),
                'label' => mb_substr($label, 0, 200),
                'type' => $type,
                'required' => filter_var($item['required'] ?? false, FILTER_VALIDATE_BOOLEAN),
                'options' => $options,
            ];
        }

        return $fields;
    }

    private function answersAsText(array $answers): string
    {
        $lines = [];
        foreach ($answers as $answer) {
            $value = is_array($answer['value'] ?? null) ? implode(', ', $answer['value']) : (string)($answer['value'] ?? '');
            $lines[] = $answer['label'] . ': ' . ($value !== '' ? $value : '—');
        }

        return implode("\n", $lines);
    }

    private function presentForm(array $row): array
    {
        return [
            'id' => (int)$row['id'],
            'title' => $row['title'],
            'intro' => $row['intro'],
            'fields' => json_decode((string)$row['fields'], true) ?: [],
            'successMessage' => $row['success_message'],
            'createDeal' => (bool)$row['create_deal'],
            'owner' => $row['owner_id'] !== null ? ['id' => (int)$row['owner_id'], 'name' => $row['owner_name']] : null,
            'isActive' => (bool)$row['is_active'],
            'publicUrl' => '/app/brief/' . $row['public_token'],
            'submissionsCount' => (int)$row['submissions_count'],
            'newCount' => (int)$row['new_count'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    private function findForm(int $agencyId, int $formId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM brief_forms WHERE id = ? AND agency_id = ?');
        $stmt->execute([$formId, $agencyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row === false) {
            throw new ApiException(404, 'brief_not_found', 'Formulario no encontrado.');
        }

        return $row;
    }

    private function findSubmission(int $agencyId, int $submissionId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM brief_submissions WHERE id = ? AND agency_id = ?');
        $stmt->execute([$submissionId, $agencyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row === false) {
            throw new ApiException(404, 'brief_submission_not_found', 'Respuesta no encontrada.');
        }

        return $row;
    }

    private function actorFor(int $agencyId, ?int $ownerId): ?int
    {
        if ($ownerId !== null) {
            return $ownerId;
        }
        $stmt = $this->db->prepare("SELECT id FROM users WHERE agency_id = ? AND role = 'admin' ORDER BY id LIMIT 1");
        $stmt->execute([$agencyId]);
        $id = $stmt->fetchColumn();

        return $id !== false ? (int)$id : null;
    }
}
