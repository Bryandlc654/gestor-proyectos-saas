<?php

namespace App\Service;

use App\Security\Permissions;
use App\Security\SecretBox;
use App\Security\UrlValidator;
use App\Support\ApiException;
use DomainException;
use PDO;

/**
 * Bóveda de accesos de la agencia: usuario, contraseña y enlace de aplicaciones y plataformas.
 *
 * Seguridad:
 * - Contraseña y notas cifradas con SecretBox (AES-256-GCM), atadas a la agencia y al campo.
 * - El listado nunca incluye secretos: se entregan uno a uno con reveal(), que queda auditado
 *   y tiene un límite por usuario para frenar extracciones masivas.
 * - Visibilidad por entrada: equipo, solo administradores/PM, o privada (creador + administradores).
 *   Las entradas vinculadas a un proyecto solo las ve, además, quien tiene acceso a ese proyecto.
 */
final class VaultService
{
    public const CATEGORIES = [
        'hosting' => 'Hosting y servidores',
        'dominio' => 'Dominios y DNS',
        'cms' => 'CMS y sitios web',
        'redes' => 'Redes sociales',
        'correo' => 'Correo electrónico',
        'ads' => 'Publicidad',
        'analitica' => 'Analítica y SEO',
        'software' => 'Software y SaaS',
        'banco' => 'Bancos y pagos',
        'otro' => 'Otro',
    ];

    public const VISIBILITIES = [
        'team' => 'Todo el equipo con acceso a la bóveda',
        'managers' => 'Solo administradores y project managers',
        'private' => 'Solo yo (y los administradores)',
    ];

    /** Máximo de secretos revelados/copiados por usuario en la ventana de tiempo. */
    public const REVEAL_LIMIT = 120;
    public const REVEAL_WINDOW_MINUTES = 10;

    private const MAX_LIST = 500;

    public function __construct(private readonly PDO $db, private readonly ?SecretBox $box)
    {
    }

    public function isConfigured(): bool
    {
        return $this->box !== null;
    }

    public static function isManager(string $role): bool
    {
        return $role === Permissions::ADMIN || $role === Permissions::PROJECT_MANAGER;
    }

    /**
     * @param int[] $visibleProjectIds proyectos a los que el usuario tiene acceso
     * @param array{q?: string, category?: string, project_id?: int} $filters
     * @return array<int, array<string, mixed>>
     */
    public function list(int $agencyId, int $userId, string $role, array $visibleProjectIds, array $filters = []): array
    {
        [$where, $params] = $this->visibilityClause($agencyId, $userId, $role, $visibleProjectIds);

        $q = trim((string)($filters['q'] ?? ''));
        if ($q !== '') {
            $like = '%' . addcslashes($q, '%_\\') . '%';
            $where .= ' AND (e.title LIKE ? OR e.url LIKE ? OR e.username LIKE ?)';
            array_push($params, $like, $like, $like);
        }
        $category = (string)($filters['category'] ?? '');
        if ($category !== '' && isset(self::CATEGORIES[$category])) {
            $where .= ' AND e.category = ?';
            $params[] = $category;
        }
        $projectId = (int)($filters['project_id'] ?? 0);
        if ($projectId > 0) {
            $where .= ' AND e.project_id = ?';
            $params[] = $projectId;
        } elseif (($filters['project_id'] ?? null) === -1) {
            $where .= ' AND e.project_id IS NULL';
        }

        $stmt = $this->db->prepare("
            SELECT e.id, e.project_id, e.title, e.category, e.url, e.username, e.visibility,
                   e.created_by, e.password_changed_at, e.created_at, e.updated_at,
                   (e.password_cipher IS NOT NULL) AS has_password,
                   (e.notes_cipher IS NOT NULL) AS has_notes,
                   p.name AS project_name, p.color AS project_color,
                   cu.name AS created_by_name, uu.name AS updated_by_name
            FROM vault_entries e
            LEFT JOIN projects p ON p.id = e.project_id
            LEFT JOIN users cu ON cu.id = e.created_by
            LEFT JOIN users uu ON uu.id = e.updated_by
            WHERE {$where}
            ORDER BY e.title ASC, e.id ASC
            LIMIT " . self::MAX_LIST
        );
        $stmt->execute($params);

        return array_map(fn(array $row): array => $this->present($row, $userId, $role), $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @param int[] $visibleProjectIds */
    public function reveal(int $agencyId, int $entryId, int $userId, string $role, array $visibleProjectIds, string $purpose): array
    {
        $this->requireBox();
        $entry = $this->findVisible($agencyId, $entryId, $userId, $role, $visibleProjectIds);

        $stmt = $this->db->prepare("
            SELECT COUNT(*) FROM vault_access_log
            WHERE user_id = ? AND action IN ('reveal', 'copy') AND created_at > (NOW() - INTERVAL " . self::REVEAL_WINDOW_MINUTES . " MINUTE)
        ");
        $stmt->execute([$userId]);
        if ((int)$stmt->fetchColumn() >= self::REVEAL_LIMIT) {
            throw new ApiException(429, 'vault_rate_limited', 'Has consultado demasiadas contraseñas en poco tiempo. Espera unos minutos.');
        }

        $version = (int)$entry['key_version'];
        $password = $entry['password_cipher'] !== null
            ? $this->box->decrypt((string)$entry['password_cipher'], $version, $this->context($agencyId, 'password'))
            : '';
        $notes = $entry['notes_cipher'] !== null
            ? $this->box->decrypt((string)$entry['notes_cipher'], $version, $this->context($agencyId, 'notes'))
            : '';

        $this->log($agencyId, $entryId, (string)$entry['title'], $userId, in_array($purpose, ['copy', 'edit'], true) ? $purpose : 'reveal');

        return ['password' => $password, 'notes' => $notes];
    }

    /** @param int[] $visibleProjectIds @param array<string, mixed> $input */
    public function create(int $agencyId, int $userId, string $role, array $visibleProjectIds, array $input): int
    {
        $this->requireBox();
        $data = $this->validate($agencyId, $userId, $role, $visibleProjectIds, $input);

        $this->db->prepare("
            INSERT INTO vault_entries
                (agency_id, project_id, title, category, url, username, password_cipher, notes_cipher, key_version, visibility, created_by, updated_by, password_changed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ")->execute([
            $agencyId,
            $data['project_id'],
            $data['title'],
            $data['category'],
            $data['url'],
            $data['username'],
            $this->encryptOrNull($data['password'], $agencyId, 'password'),
            $this->encryptOrNull($data['notes'], $agencyId, 'notes'),
            $this->box->currentVersion(),
            $data['visibility'],
            $userId,
            $userId,
            $data['password'] !== '' ? date('Y-m-d H:i:s') : null,
        ]);
        $id = (int)$this->db->lastInsertId();
        $this->log($agencyId, $id, $data['title'], $userId, 'create');

        return $id;
    }

    /** @param int[] $visibleProjectIds @param array<string, mixed> $input */
    public function update(int $agencyId, int $entryId, int $userId, string $role, array $visibleProjectIds, array $input): void
    {
        $this->requireBox();
        $entry = $this->findVisible($agencyId, $entryId, $userId, $role, $visibleProjectIds);
        if (!$this->canEdit($entry, $userId, $role)) {
            throw new ApiException(403, 'vault_forbidden', 'Solo quien creó este acceso o un administrador/PM puede modificarlo.');
        }
        $data = $this->validate($agencyId, $userId, $role, $visibleProjectIds, $input);

        // Una entrada privada sigue siendo de su creador: otro usuario no puede cambiar su visibilidad.
        if ($entry['visibility'] === 'private' && (int)$entry['created_by'] !== $userId) {
            $data['visibility'] = 'private';
        }

        // Re-cifrar siempre con la clave actual: la entrada queda migrada a la última versión.
        $version = (int)$entry['key_version'];
        $oldPassword = $entry['password_cipher'] !== null
            ? $this->box->decrypt((string)$entry['password_cipher'], $version, $this->context($agencyId, 'password'))
            : '';
        $password = array_key_exists('password', $input) ? $data['password'] : $oldPassword;
        $notes = array_key_exists('notes', $input)
            ? $data['notes']
            : ($entry['notes_cipher'] !== null ? $this->box->decrypt((string)$entry['notes_cipher'], $version, $this->context($agencyId, 'notes')) : '');
        $passwordChanged = !hash_equals($oldPassword, $password);

        $this->db->prepare("
            UPDATE vault_entries
            SET project_id = ?, title = ?, category = ?, url = ?, username = ?, password_cipher = ?, notes_cipher = ?,
                key_version = ?, visibility = ?, updated_by = ?,
                password_changed_at = " . ($passwordChanged ? 'NOW()' : 'password_changed_at') . "
            WHERE id = ? AND agency_id = ?
        ")->execute([
            $data['project_id'],
            $data['title'],
            $data['category'],
            $data['url'],
            $data['username'],
            $this->encryptOrNull($password, $agencyId, 'password'),
            $this->encryptOrNull($notes, $agencyId, 'notes'),
            $this->box->currentVersion(),
            $data['visibility'],
            $userId,
            $entryId,
            $agencyId,
        ]);
        $this->log($agencyId, $entryId, $data['title'], $userId, $passwordChanged ? 'password' : 'update');
    }

    /** @param int[] $visibleProjectIds */
    public function delete(int $agencyId, int $entryId, int $userId, string $role, array $visibleProjectIds): void
    {
        $entry = $this->findVisible($agencyId, $entryId, $userId, $role, $visibleProjectIds);
        if (!$this->canEdit($entry, $userId, $role)) {
            throw new ApiException(403, 'vault_forbidden', 'Solo quien creó este acceso o un administrador/PM puede eliminarlo.');
        }
        $this->log($agencyId, $entryId, (string)$entry['title'], $userId, 'delete');
        $this->db->prepare('DELETE FROM vault_entries WHERE id = ? AND agency_id = ?')->execute([$entryId, $agencyId]);
    }

    /** @return array<int, array<string, mixed>> */
    public function accessLog(int $agencyId, ?int $entryId = null, int $limit = 200): array
    {
        $sql = "
            SELECT l.id, l.entry_id, l.entry_title, l.action, l.ip, l.created_at, u.name AS user_name
            FROM vault_access_log l
            LEFT JOIN users u ON u.id = l.user_id
            WHERE l.agency_id = ?";
        $params = [$agencyId];
        if ($entryId !== null) {
            $sql .= ' AND l.entry_id = ?';
            $params[] = $entryId;
        }
        $sql .= ' ORDER BY l.id DESC LIMIT ' . max(1, min(1000, $limit));
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);

        return array_map(static fn(array $row): array => [
            'id' => (int)$row['id'],
            'entryId' => $row['entry_id'] !== null ? (int)$row['entry_id'] : null,
            'entryTitle' => $row['entry_title'],
            'action' => $row['action'],
            'ip' => $row['ip'],
            'user' => $row['user_name'],
            'createdAt' => $row['created_at'],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    /**
     * Re-cifra con la clave actual todas las entradas cifradas con versiones anteriores.
     * Se procesa por lotes para no cargar toda la tabla en memoria.
     */
    public function reencryptAll(int $batchSize = 200): int
    {
        $this->requireBox();
        $current = $this->box->currentVersion();
        $total = 0;
        $select = $this->db->prepare("
            SELECT id, agency_id, password_cipher, notes_cipher, key_version
            FROM vault_entries WHERE key_version <> ? ORDER BY id LIMIT " . max(1, $batchSize)
        );
        $update = $this->db->prepare('UPDATE vault_entries SET password_cipher = ?, notes_cipher = ?, key_version = ? WHERE id = ? AND key_version = ?');

        do {
            $select->execute([$current]);
            $rows = $select->fetchAll(PDO::FETCH_ASSOC);
            foreach ($rows as $row) {
                $agencyId = (int)$row['agency_id'];
                $version = (int)$row['key_version'];
                $password = $row['password_cipher'] !== null ? $this->box->decrypt((string)$row['password_cipher'], $version, $this->context($agencyId, 'password')) : null;
                $notes = $row['notes_cipher'] !== null ? $this->box->decrypt((string)$row['notes_cipher'], $version, $this->context($agencyId, 'notes')) : null;
                $update->execute([
                    $password !== null ? $this->box->encrypt($password, $this->context($agencyId, 'password')) : null,
                    $notes !== null ? $this->box->encrypt($notes, $this->context($agencyId, 'notes')) : null,
                    $current,
                    (int)$row['id'],
                    $version,
                ]);
                $total++;
            }
        } while (count($rows) === $batchSize);

        return $total;
    }

    /** @return array<int, int> versión de clave => número de entradas */
    public function keyVersionStats(): array
    {
        $stats = [];
        foreach ($this->db->query('SELECT key_version, COUNT(*) AS total FROM vault_entries GROUP BY key_version')->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $stats[(int)$row['key_version']] = (int)$row['total'];
        }
        return $stats;
    }

    // ---------------------------------------------------------------------------------------------

    /** @param int[] $visibleProjectIds @return array{0: string, 1: array<int, mixed>} */
    private function visibilityClause(int $agencyId, int $userId, string $role, array $visibleProjectIds): array
    {
        $where = 'e.agency_id = ?';
        $params = [$agencyId];
        if ($role === Permissions::ADMIN) {
            return [$where, $params];
        }

        $isManager = self::isManager($role);
        $where .= " AND (e.created_by = ? OR e.visibility = 'team'" . ($isManager ? " OR e.visibility = 'managers'" : '') . ')';
        $params[] = $userId;

        if (!$isManager) {
            $ids = array_values(array_unique(array_map('intval', $visibleProjectIds)));
            if ($ids === []) {
                $where .= ' AND (e.project_id IS NULL OR e.created_by = ?)';
                $params[] = $userId;
            } else {
                $where .= ' AND (e.project_id IS NULL OR e.created_by = ? OR e.project_id IN (' . implode(',', array_fill(0, count($ids), '?')) . '))';
                $params[] = $userId;
                array_push($params, ...$ids);
            }
        }

        return [$where, $params];
    }

    /** @param int[] $visibleProjectIds */
    private function findVisible(int $agencyId, int $entryId, int $userId, string $role, array $visibleProjectIds): array
    {
        [$where, $params] = $this->visibilityClause($agencyId, $userId, $role, $visibleProjectIds);
        $stmt = $this->db->prepare("SELECT e.* FROM vault_entries e WHERE e.id = ? AND {$where}");
        $stmt->execute([$entryId, ...$params]);
        $entry = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($entry === false) {
            throw new ApiException(404, 'vault_not_found', 'Acceso no encontrado.');
        }

        return $entry;
    }

    private function canEdit(array $entry, int $userId, string $role): bool
    {
        return self::isManager($role) || (int)$entry['created_by'] === $userId;
    }

    /** @param int[] $visibleProjectIds @param array<string, mixed> $input */
    private function validate(int $agencyId, int $userId, string $role, array $visibleProjectIds, array $input): array
    {
        $title = trim((string)($input['title'] ?? ''));
        $category = (string)($input['category'] ?? 'otro');
        $url = trim((string)($input['url'] ?? ''));
        $username = trim((string)($input['username'] ?? ''));
        $password = (string)($input['password'] ?? '');
        $notes = trim((string)($input['notes'] ?? ''));
        $visibility = (string)($input['visibility'] ?? 'team');
        $projectId = (int)($input['project_id'] ?? 0);

        if ($title === '' || mb_strlen($title) > 150) {
            throw new DomainException('El nombre del acceso es obligatorio (máximo 150 caracteres).');
        }
        if (!isset(self::CATEGORIES[$category])) {
            $category = 'otro';
        }
        if ($url !== '') {
            if (!preg_match('~^[a-z][a-z0-9+.-]*://~i', $url)) {
                $url = 'https://' . $url;
            }
            if (mb_strlen($url) > 500 || !UrlValidator::isSafe($url)) {
                throw new DomainException('El enlace no es válido (usa una dirección http:// o https://).');
            }
        }
        if (mb_strlen($username) > 255) {
            throw new DomainException('El usuario no debe superar los 255 caracteres.');
        }
        if (strlen($password) > 4096) {
            throw new DomainException('La contraseña es demasiado larga.');
        }
        if (mb_strlen($notes) > 20000) {
            throw new DomainException('Las notas son demasiado largas.');
        }
        if ($username === '' && $password === '' && $url === '') {
            throw new DomainException('Indica al menos el usuario, la contraseña o el enlace.');
        }
        if (!isset(self::VISIBILITIES[$visibility])) {
            $visibility = 'team';
        }
        if ($visibility === 'managers' && !self::isManager($role)) {
            throw new DomainException('Solo administradores y project managers pueden restringir un acceso a su rol.');
        }

        if ($projectId > 0) {
            $stmt = $this->db->prepare('SELECT id FROM projects WHERE id = ? AND agency_id = ?');
            $stmt->execute([$projectId, $agencyId]);
            if ($stmt->fetchColumn() === false) {
                throw new DomainException('El proyecto no pertenece a tu agencia.');
            }
            if (!self::isManager($role) && !in_array($projectId, array_map('intval', $visibleProjectIds), true)) {
                throw new DomainException('No tienes acceso a ese proyecto.');
            }
        }

        return [
            'title' => $title,
            'category' => $category,
            'url' => $url !== '' ? $url : null,
            'username' => $username !== '' ? $username : null,
            'password' => $password,
            'notes' => $notes,
            'visibility' => $visibility,
            'project_id' => $projectId > 0 ? $projectId : null,
        ];
    }

    private function present(array $row, int $userId, string $role): array
    {
        return [
            'id' => (int)$row['id'],
            'title' => $row['title'],
            'category' => $row['category'],
            'url' => $row['url'],
            'username' => $row['username'],
            'visibility' => $row['visibility'],
            'hasPassword' => (bool)$row['has_password'],
            'hasNotes' => (bool)$row['has_notes'],
            'project' => $row['project_id'] !== null
                ? ['id' => (int)$row['project_id'], 'name' => $row['project_name'], 'color' => $row['project_color'] ?: '#0E66FF']
                : null,
            'createdBy' => $row['created_by_name'],
            'updatedBy' => $row['updated_by_name'],
            'passwordChangedAt' => $row['password_changed_at'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
            'canEdit' => self::isManager($role) || (int)$row['created_by'] === $userId,
            'isOwn' => (int)$row['created_by'] === $userId,
        ];
    }

    private function encryptOrNull(string $value, int $agencyId, string $field): ?string
    {
        return $value === '' ? null : $this->box->encrypt($value, $this->context($agencyId, $field));
    }

    private function context(int $agencyId, string $field): string
    {
        return 'vertice-vault|agency:' . $agencyId . '|field:' . $field;
    }

    private function log(int $agencyId, ?int $entryId, string $title, int $userId, string $action): void
    {
        $this->db->prepare('
            INSERT INTO vault_access_log (agency_id, entry_id, entry_title, user_id, action, ip, user_agent)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ')->execute([
            $agencyId,
            $entryId,
            mb_substr($title, 0, 150),
            $userId,
            $action,
            substr((string)($_SERVER['HTTP_CF_CONNECTING_IP'] ?? $_SERVER['REMOTE_ADDR'] ?? ''), 0, 45) ?: null,
            mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255) ?: null,
        ]);
    }

    private function requireBox(): void
    {
        if ($this->box === null) {
            throw new ApiException(503, 'vault_not_configured', 'La bóveda no está configurada en el servidor (falta VAULT_KEY).');
        }
    }
}
