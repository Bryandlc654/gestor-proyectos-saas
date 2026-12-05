<?php

namespace App\Service;

use App\Repository\ActivityRepository;
use App\Support\EmailTemplate;
use App\Support\Mailer;
use DomainException;
use PDO;
use Throwable;

/** Recuperación de contraseña por enlace de un solo uso (60 minutos). */
final class PasswordResetService
{
    public const TTL_MINUTES = 60;
    /** El enlace para crear la contraseña de una cuenta nueva dura más: la persona puede tardar en verlo. */
    public const WELCOME_TTL_DAYS = 7;

    public function __construct(
        private readonly PDO $db,
        private readonly Mailer $mailer,
        private readonly ActivityRepository $activity,
        private readonly string $baseUrl = '',
        private readonly string $appName = 'Vértice',
    ) {
    }

    /** Solicita el enlace. No revela si el correo existe. */
    public function request(string $email): void
    {
        $email = mb_strtolower(trim($email));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return;
        }

        $stmt = $this->db->prepare("SELECT id, agency_id, name FROM users WHERE email = ?");
        $stmt->execute([$email]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$user) {
            return;
        }

        try {
            $token = bin2hex(random_bytes(32));
            $this->db->prepare("DELETE FROM password_resets WHERE user_id = ?")->execute([$user['id']]);
            $this->db->prepare("
                INSERT INTO password_resets (user_id, token_hash, expires_at)
                VALUES (?, ?, DATE_ADD(NOW(), INTERVAL " . self::TTL_MINUTES . " MINUTE))
            ")->execute([(int)$user['id'], hash('sha256', $token)]);

            $link = ($this->baseUrl !== '' ? rtrim($this->baseUrl, '/') : '') . '/reset-password?token=' . urlencode($token);

            $text = "Hola " . $user['name'] . ",\n\n"
                . "Recibimos una solicitud para restablecer tu contraseña. El enlace caduca en "
                . self::TTL_MINUTES . " minutos y solo se puede usar una vez:\n\n"
                . $link . "\n\n"
                . "Si no fuiste tú, ignora este mensaje.";

            $html = EmailTemplate::render([
                'eyebrow' => 'Seguridad',
                'title' => 'Restablece tu contraseña',
                'preheader' => 'Solicitud para crear una nueva contraseña en ' . $this->appName . '.',
                'paragraphs' => [
                    'Hola ' . $user['name'] . ',',
                    'Recibimos una solicitud para restablecer la contraseña de tu cuenta. Pulsa el botón para elegir una nueva.',
                ],
                'cta_label' => 'Crear nueva contraseña',
                'cta_url' => $link,
                'note' => 'El enlace caduca en ' . self::TTL_MINUTES . ' minutos y solo se puede usar una vez. Si no fuiste tú, ignora este mensaje: tu contraseña no cambiará.',
                'app_name' => $this->appName,
                'app_url' => $this->baseUrl,
            ]);

            $this->mailer->send($email, 'Restablece tu contraseña de ' . $this->appName, $text, $html);
            $this->activity->logByUser((int)$user['id'], null, 'password.reset_requested', 'Solicitó recuperar su contraseña');
        } catch (Throwable $e) {
            error_log('password reset: ' . $e->getMessage());
        }
    }

    /**
     * Correo de bienvenida para una cuenta creada por la administración.
     * - $createPassword: incluye un enlace (7 días, un solo uso) para que la persona elija su contraseña.
     * - Si no, avisa de que la cuenta está lista; la contraseña inicial se la da quien la creó (nunca va por correo).
     * Devuelve si el servidor de correo aceptó el mensaje.
     */
    public function sendWelcome(int $userId, string $agencyName, string $roleLabel, bool $createPassword): bool
    {
        $stmt = $this->db->prepare('SELECT id, name, email FROM users WHERE id = ?');
        $stmt->execute([$userId]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$user) {
            return false;
        }
        $base = $this->baseUrl !== '' ? rtrim($this->baseUrl, '/') : '';

        if ($createPassword) {
            $token = bin2hex(random_bytes(32));
            $this->db->prepare('DELETE FROM password_resets WHERE user_id = ?')->execute([$userId]);
            $this->db->prepare('
                INSERT INTO password_resets (user_id, token_hash, expires_at)
                VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ' . self::WELCOME_TTL_DAYS . ' DAY))
            ')->execute([$userId, hash('sha256', $token)]);
            $link = $base . '/app/reset-password?token=' . urlencode($token) . '&bienvenida=1';
            $intro = $agencyName . ' te dio acceso a su espacio de trabajo en ' . $this->appName . ' con el rol de ' . $roleLabel . '.';

            $text = 'Hola ' . $user['name'] . ",

" . $intro . "

"
                . 'Crea tu contraseña con este enlace (válido ' . self::WELCOME_TTL_DAYS . " días, un solo uso):
" . $link . "

"
                . 'Después podrás entrar con tu correo (' . $user['email'] . ') y esa contraseña.';
            $html = EmailTemplate::render([
                'eyebrow' => 'Bienvenida',
                'title' => 'Te dieron acceso a ' . $agencyName,
                'preheader' => 'Crea tu contraseña para entrar a ' . $agencyName . ' en ' . $this->appName . '.',
                'paragraphs' => [
                    'Hola ' . $user['name'] . ',',
                    $intro,
                    'Para entrar, elige tu contraseña. Tu usuario es tu correo: ' . $user['email'] . '.',
                ],
                'cta_label' => 'Crear mi contraseña',
                'cta_url' => $link,
                'note' => 'El enlace caduca en ' . self::WELCOME_TTL_DAYS . ' días y solo se puede usar una vez. Si caduca, usa "¿La olvidaste?" en la página de inicio de sesión.',
                'app_name' => $this->appName,
                'app_url' => $this->baseUrl,
            ]);
            $subject = 'Crea tu contraseña para entrar a ' . $agencyName;
        } else {
            $link = $base . '/app/login';
            $intro = $agencyName . ' creó tu cuenta en ' . $this->appName . ' con el rol de ' . $roleLabel . '.';
            $text = 'Hola ' . $user['name'] . ",

" . $intro . "

"
                . 'Entra en ' . $link . ' con tu correo (' . $user['email'] . ") y la contraseña inicial que te dará quien creó tu cuenta.
"
                . 'Por seguridad, la contraseña no se envía por correo. Podrás cambiarla desde tu perfil.';
            $html = EmailTemplate::render([
                'eyebrow' => 'Bienvenida',
                'title' => 'Tu cuenta en ' . $agencyName . ' está lista',
                'preheader' => $intro,
                'paragraphs' => [
                    'Hola ' . $user['name'] . ',',
                    $intro,
                    'Entra con tu correo (' . $user['email'] . ') y la contraseña inicial que te dará quien creó tu cuenta. Por seguridad, la contraseña no se envía por correo.',
                ],
                'cta_label' => 'Entrar',
                'cta_url' => $link,
                'note' => 'Podrás cambiar la contraseña desde tu perfil. Si no la tienes, usa "¿La olvidaste?" en la página de inicio de sesión.',
                'app_name' => $this->appName,
                'app_url' => $this->baseUrl,
            ]);
            $subject = 'Tu cuenta en ' . $agencyName . ' está lista';
        }

        $sent = $this->mailer->send((string)$user['email'], $subject, $text, $html);
        $this->activity->logByUser($userId, null, 'account.welcome_sent', $sent ? 'Se envió el correo de bienvenida' : 'No se pudo enviar el correo de bienvenida');
        return $sent;
    }

    /** @return array{id: int, agency_id: int, name: string, email: string}|null */
    public function findValid(string $token): ?array
    {
        if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
            return null;
        }
        $stmt = $this->db->prepare("
            SELECT u.id, u.agency_id, u.name, u.email
            FROM password_resets pr
            INNER JOIN users u ON u.id = pr.user_id
            WHERE pr.token_hash = ? AND pr.used_at IS NULL AND pr.expires_at > NOW()
        ");
        $stmt->execute([hash('sha256', $token)]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ? [
            'id' => (int)$row['id'],
            'agency_id' => (int)$row['agency_id'],
            'name' => $row['name'],
            'email' => $row['email'],
        ] : null;
    }

    /** @return array{id: int, agency_id: int, name: string, email: string} */
    public function reset(string $token, string $password, string $passwordConfirm): array
    {
        $user = $this->findValid($token);
        if ($user === null) {
            throw new DomainException('El enlace no es válido o ya caducó. Solicita uno nuevo.');
        }
        if (strlen($password) < 8) {
            throw new DomainException('La contraseña debe tener al menos 8 caracteres.');
        }
        if (!hash_equals($password, $passwordConfirm)) {
            throw new DomainException('Las contraseñas no coinciden.');
        }

        $this->db->beginTransaction();
        try {
            $this->db->prepare("UPDATE users SET password = ?, session_version = session_version + 1 WHERE id = ?")
                ->execute([password_hash($password, PASSWORD_DEFAULT), $user['id']]);
            $this->db->prepare("
                UPDATE password_resets SET used_at = NOW() WHERE token_hash = ?
            ")->execute([hash('sha256', $token)]);
            $this->db->prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL")
                ->execute([$user['id']]);
            $this->db->prepare("DELETE FROM login_attempts WHERE email = ?")->execute([$user['email']]);
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        $this->activity->logByUser($user['id'], null, 'password.reset', 'Restableció su contraseña');
        return $user;
    }
}
