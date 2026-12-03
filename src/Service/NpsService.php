<?php

namespace App\Service;

use App\Support\ApiException;
use App\Support\EmailTemplate;
use App\Support\Mailer;
use DateTimeImmutable;
use DomainException;
use PDO;
use Throwable;

/**
 * Encuestas NPS (Net Promoter Score): "¿Qué probabilidad hay de que nos recomiendes?" de 0 a 10.
 *
 * - Promotores 9-10, pasivos 7-8, detractores 0-6. NPS = % promotores − % detractores (de −100 a 100).
 * - Cada destinatario recibe un enlace /app/nps/{token}. Solo se guarda el hash SHA-256 del token,
 *   así que una copia de la base de datos no permite responder en nombre de nadie.
 * - Envío automático al completar un proyecto (configurable por agencia) a sus clientes, sin repetir
 *   al mismo correo y proyecto en COOLDOWN_DAYS. También se puede enviar a mano a cualquier correo.
 * - Una respuesta de detractor avisa a los administradores para actuar a tiempo.
 */
final class NpsService
{
    public const DEFAULT_QUESTION = '¿Qué probabilidad hay de que nos recomiendes a un amigo o colega?';
    public const COOLDOWN_DAYS = 90;
    public const EXPIRES_DAYS = 30;

    public function __construct(
        private readonly PDO $db,
        private readonly Mailer $mailer,
        private readonly string $baseUrl,
        private readonly ?NotificationService $notifications = null,
    ) {
    }

    public static function category(int $score): string
    {
        return $score >= 9 ? 'promoter' : ($score >= 7 ? 'passive' : 'detractor');
    }

    /** @param int[] $scores @return array{nps: ?int, promoters: int, passives: int, detractors: int, responses: int} */
    public static function compute(array $scores): array
    {
        $counts = ['promoter' => 0, 'passive' => 0, 'detractor' => 0];
        foreach ($scores as $score) {
            $counts[self::category((int)$score)]++;
        }
        $total = count($scores);

        return [
            'nps' => $total > 0 ? (int)round(($counts['promoter'] - $counts['detractor']) * 100 / $total) : null,
            'promoters' => $counts['promoter'],
            'passives' => $counts['passive'],
            'detractors' => $counts['detractor'],
            'responses' => $total,
        ];
    }

    /** @return array{autoOnComplete: bool, question: string} */
    public function settings(int $agencyId): array
    {
        $stmt = $this->db->prepare('SELECT auto_on_complete, question FROM nps_settings WHERE agency_id = ?');
        $stmt->execute([$agencyId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return [
            'autoOnComplete' => $row === false ? true : (bool)$row['auto_on_complete'],
            'question' => $row !== false && $row['question'] ? $row['question'] : self::DEFAULT_QUESTION,
        ];
    }

    public function saveSettings(int $agencyId, bool $autoOnComplete, string $question): void
    {
        $question = trim($question);
        if (mb_strlen($question) > 255) {
            throw new DomainException('La pregunta no debe superar los 255 caracteres.');
        }
        $this->db->prepare('
            INSERT INTO nps_settings (agency_id, auto_on_complete, question) VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE auto_on_complete = VALUES(auto_on_complete), question = VALUES(question)
        ')->execute([$agencyId, $autoOnComplete ? 1 : 0, $question !== '' && $question !== self::DEFAULT_QUESTION ? $question : null]);
    }

    /** Panel: resumen, evolución mensual y respuestas. */
    public function dashboard(int $agencyId, int $months = 12): array
    {
        $since = (new DateTimeImmutable('first day of this month'))->modify('-' . ($months - 1) . ' month')->format('Y-m-d');

        $stmt = $this->db->prepare('SELECT score, responded_at FROM nps_surveys WHERE agency_id = ? AND responded_at IS NOT NULL AND responded_at >= ?');
        $stmt->execute([$agencyId, $since]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $byMonth = [];
        for ($i = $months - 1; $i >= 0; $i--) {
            $byMonth[(new DateTimeImmutable('first day of this month'))->modify("-{$i} month")->format('Y-m')] = [];
        }
        foreach ($rows as $row) {
            $byMonth[substr((string)$row['responded_at'], 0, 7)][] = (int)$row['score'];
        }
        $trend = [];
        foreach ($byMonth as $month => $scores) {
            $trend[] = ['month' => $month] + self::compute($scores);
        }

        $stmt = $this->db->prepare('SELECT COUNT(*) AS sent, SUM(responded_at IS NOT NULL) AS answered FROM nps_surveys WHERE agency_id = ? AND created_at >= ?');
        $stmt->execute([$agencyId, $since]);
        $rate = $stmt->fetch(PDO::FETCH_ASSOC);

        $stmt = $this->db->prepare('
            SELECT s.*, p.name AS project_name FROM nps_surveys s
            LEFT JOIN projects p ON p.id = s.project_id
            WHERE s.agency_id = ? ORDER BY COALESCE(s.responded_at, s.created_at) DESC LIMIT 300
        ');
        $stmt->execute([$agencyId]);
        $surveys = array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'recipientName' => $row['recipient_name'],
            'recipientEmail' => $row['recipient_email'],
            'project' => $row['project_id'] !== null ? ['id' => (int)$row['project_id'], 'name' => $row['project_name']] : null,
            'trigger' => $row['trigger_type'],
            'score' => $row['score'] !== null ? (int)$row['score'] : null,
            'category' => $row['score'] !== null ? self::category((int)$row['score']) : null,
            'comment' => $row['comment'],
            'sentAt' => $row['sent_at'],
            'respondedAt' => $row['responded_at'],
            'expired' => $row['responded_at'] === null && $row['expires_at'] < date('Y-m-d H:i:s'),
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));

        return [
            'summary' => self::compute(array_map(static fn(array $row): int => (int)$row['score'], $rows)),
            'sent' => (int)($rate['sent'] ?? 0),
            'answered' => (int)($rate['answered'] ?? 0),
            'trend' => $trend,
            'surveys' => $surveys,
            'settings' => $this->settings($agencyId),
        ];
    }

    /** Envía encuestas a los clientes de un proyecto recién completado (si la agencia lo tiene activado). */
    public function onProjectCompleted(int $projectId, ?int $actorId = null): int
    {
        $stmt = $this->db->prepare('SELECT id, agency_id, name FROM projects WHERE id = ?');
        $stmt->execute([$projectId]);
        $project = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($project === false || !$this->settings((int)$project['agency_id'])['autoOnComplete']) {
            return 0;
        }
        $stmt = $this->db->prepare("
            SELECT DISTINCT u.id, u.name, u.email FROM project_members pm
            INNER JOIN users u ON u.id = pm.user_id
            WHERE pm.project_id = ? AND (u.role = 'cliente' OR pm.role = 'cliente') AND u.email <> ''
        ");
        $stmt->execute([$projectId]);
        $sent = 0;
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $client) {
            if ($this->createAndSend((int)$project['agency_id'], (string)$client['email'], (string)$client['name'], $projectId, (int)$client['id'], 'project_completed', $actorId)) {
                $sent++;
            }
        }

        return $sent;
    }

    /**
     * Envío manual. @param string[] $emails
     * @return array{sent: int, skipped: int}
     */
    public function sendManual(int $agencyId, int $userId, array $emails, ?int $projectId, string $recipientName): array
    {
        if ($projectId !== null) {
            $stmt = $this->db->prepare('SELECT 1 FROM projects WHERE id = ? AND agency_id = ?');
            $stmt->execute([$projectId, $agencyId]);
            if (!$stmt->fetchColumn()) {
                throw new DomainException('El proyecto no pertenece a tu agencia.');
            }
        }
        $emails = array_values(array_unique(array_filter(array_map(static fn($email): string => strtolower(trim((string)$email)), $emails))));
        if ($emails === []) {
            throw new DomainException('Indica al menos un correo.');
        }
        if (count($emails) > 50) {
            throw new DomainException('Envía como máximo 50 encuestas a la vez.');
        }
        foreach ($emails as $email) {
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                throw new DomainException('Correo no válido: ' . $email);
            }
        }
        $result = ['sent' => 0, 'skipped' => 0];
        foreach ($emails as $email) {
            $ok = $this->createAndSend($agencyId, $email, count($emails) === 1 ? trim($recipientName) : '', $projectId, null, 'manual', $userId);
            $result[$ok ? 'sent' : 'skipped']++;
        }

        return $result;
    }

    public function delete(int $agencyId, int $surveyId): void
    {
        $this->db->prepare('DELETE FROM nps_surveys WHERE id = ? AND agency_id = ?')->execute([$surveyId, $agencyId]);
    }

    // --- Público ---------------------------------------------------------------------------------

    public function publicSurvey(string $token): ?array
    {
        if (!preg_match('/^[a-f0-9]{48}$/', $token)) {
            return null;
        }
        $stmt = $this->db->prepare('
            SELECT s.*, a.name AS agency_name, p.name AS project_name
            FROM nps_surveys s
            INNER JOIN agencies a ON a.id = s.agency_id
            LEFT JOIN projects p ON p.id = s.project_id
            WHERE s.token_hash = ?
        ');
        $stmt->execute([hash('sha256', $token)]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row === false ? null : $row;
    }

    public function respond(string $token, int $score, string $comment): void
    {
        $survey = $this->publicSurvey($token);
        if ($survey === null) {
            throw new ApiException(404, 'nps_not_found', 'La encuesta no existe.');
        }
        if ($survey['responded_at'] !== null) {
            throw new DomainException('Ya respondiste esta encuesta. ¡Gracias!');
        }
        if ($survey['expires_at'] < date('Y-m-d H:i:s')) {
            throw new DomainException('Esta encuesta ya caducó.');
        }
        if ($score < 0 || $score > 10) {
            throw new DomainException('Elige una puntuación de 0 a 10.');
        }
        $comment = trim($comment);
        if (mb_strlen($comment) > 5000) {
            throw new DomainException('El comentario es demasiado largo.');
        }

        $stmt = $this->db->prepare('UPDATE nps_surveys SET score = ?, comment = ?, responded_at = NOW() WHERE id = ? AND responded_at IS NULL');
        $stmt->execute([$score, $comment !== '' ? $comment : null, (int)$survey['id']]);
        if ($stmt->rowCount() === 0) {
            throw new DomainException('Ya respondiste esta encuesta. ¡Gracias!');
        }

        if ($this->notifications !== null) {
            $who = $survey['recipient_name'] ?: $survey['recipient_email'];
            $where = $survey['project_name'] ? ' (proyecto ' . $survey['project_name'] . ')' : '';
            $isDetractor = self::category($score) === 'detractor';
            $this->notifications->notifyAgencyAdmins(
                (int)$survey['agency_id'],
                'nps.response',
                $isDetractor ? 'Cliente insatisfecho: NPS ' . $score . '/10' : 'Nueva respuesta NPS: ' . $score . '/10',
                $who . $where . ' respondió ' . $score . '/10.' . ($comment !== '' ? ' «' . mb_substr($comment, 0, 200) . '»' : ''),
                '/app/nps',
                $isDetractor
            );
        }
    }

    // ---------------------------------------------------------------------------------------------

    private function createAndSend(int $agencyId, string $email, string $name, ?int $projectId, ?int $userId, string $trigger, ?int $createdBy): bool
    {
        $email = strtolower(trim($email));
        $stmt = $this->db->prepare('
            SELECT 1 FROM nps_surveys
            WHERE agency_id = ? AND recipient_email = ? AND project_id <=> ? AND created_at > (NOW() - INTERVAL ' . self::COOLDOWN_DAYS . ' DAY)
            LIMIT 1
        ');
        $stmt->execute([$agencyId, $email, $projectId]);
        if ($stmt->fetchColumn()) {
            return false;
        }

        $settings = $this->settings($agencyId);
        $token = bin2hex(random_bytes(24));
        $this->db->prepare('
            INSERT INTO nps_surveys (agency_id, project_id, user_id, recipient_name, recipient_email, token_hash, trigger_type, question, expires_at, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ')->execute([
            $agencyId, $projectId, $userId, $name !== '' ? mb_substr($name, 0, 150) : null, $email, hash('sha256', $token), $trigger,
            $settings['question'], (new DateTimeImmutable('+' . self::EXPIRES_DAYS . ' days'))->format('Y-m-d H:i:s'), $createdBy,
        ]);
        $surveyId = (int)$this->db->lastInsertId();

        try {
            $stmt = $this->db->prepare('SELECT a.name AS agency, p.name AS project FROM agencies a LEFT JOIN projects p ON p.id = ? WHERE a.id = ?');
            $stmt->execute([$projectId, $agencyId]);
            $names = $stmt->fetch(PDO::FETCH_ASSOC) ?: ['agency' => '', 'project' => null];
            $link = rtrim($this->baseUrl, '/') . '/app/nps/' . $token;
            $intro = $names['project']
                ? 'Acabamos de terminar el proyecto "' . $names['project'] . '" y queremos saber cómo fue tu experiencia.'
                : 'Queremos saber cómo está siendo tu experiencia trabajando con nosotros.';
            $html = EmailTemplate::render([
                'eyebrow' => $names['agency'],
                'title' => '¿Nos ayudas con una pregunta?',
                'preheader' => $settings['question'],
                'paragraphs' => [($name !== '' ? 'Hola ' . $name . ',' : 'Hola,'), $intro, $settings['question'] . ' Solo te tomará 30 segundos.'],
                'cta_label' => 'Responder la encuesta',
                'cta_url' => $link,
                'note' => 'El enlace es personal y caduca en ' . self::EXPIRES_DAYS . ' días.',
                'app_name' => $names['agency'],
                'app_url' => $this->baseUrl,
            ]);
            $text = $intro . "\n\n" . $settings['question'] . "\n" . $link;
            if ($this->mailer->send($email, $names['agency'] . ': ¿nos ayudas con una pregunta?', $text, $html)) {
                $this->db->prepare('UPDATE nps_surveys SET sent_at = NOW() WHERE id = ?')->execute([$surveyId]);
            }
        } catch (Throwable $e) {
            error_log('nps mail: ' . $e->getMessage());
        }

        return true;
    }
}
