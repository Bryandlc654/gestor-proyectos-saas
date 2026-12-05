<?php

namespace App\Service;

/**
 * Enlace con el servidor de tiempo real (WebSocket) de la VPS: firma los permisos de conexión del
 * navegador y le avisa de lo que pasa ("hay un mensaje nuevo en el canal X").
 *
 * Es opcional: sin REALTIME_URL y sus claves no hace nada y la app sigue funcionando con sondeo.
 * Un fallo al avisar nunca rompe la petición (lo nuevo ya está guardado; el sondeo lo recoge).
 */
final class RealtimeService
{
    public const TOKEN_TTL = 600;
    public const MAX_CHANNELS = 200;

    public function __construct(
        private readonly string $url,
        private readonly string $jwtSecret,
        private readonly string $publishSecret,
        private readonly float $timeoutSeconds = 2.0,
    ) {
    }

    public function enabled(): bool
    {
        return $this->url !== '' && strlen($this->jwtSecret) >= 32 && strlen($this->publishSecret) >= 32;
    }

    public static function chatChannel(int $channelId): string
    {
        return 'chat.' . $channelId;
    }

    public static function userChannel(int $userId): string
    {
        return 'user.' . $userId;
    }

    /** URL wss:// a la que se conecta el navegador. */
    public function socketUrl(): string
    {
        return preg_replace('#^http#i', 'ws', rtrim($this->url, '/')) . '/ws';
    }

    /**
     * Permiso de conexión (JWT HS256) para esos canales.
     *
     * @param string[] $channels
     */
    public function token(int $userId, array $channels, int $ttl = self::TOKEN_TTL, ?int $now = null): string
    {
        $now ??= time();
        $channels = array_slice(array_values(array_unique($channels)), 0, self::MAX_CHANNELS);
        $header = self::base64url(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $payload = self::base64url(json_encode(['sub' => $userId, 'ch' => $channels, 'iat' => $now, 'exp' => $now + $ttl], JSON_UNESCAPED_SLASHES));
        $signature = self::base64url(hash_hmac('sha256', $header . '.' . $payload, $this->jwtSecret, true));
        return $header . '.' . $payload . '.' . $signature;
    }

    /**
     * Avisa a quienes estén suscritos a esos canales. Devuelve si el servidor lo aceptó.
     *
     * @param string[] $channels
     * @param array<string, mixed> $data
     */
    public function publish(array $channels, string $event, array $data = []): bool
    {
        $channels = array_values(array_unique($channels));
        if (!$this->enabled() || $channels === [] || !function_exists('curl_init')) {
            return false;
        }
        $ok = true;
        foreach (array_chunk($channels, 100) as $chunk) {
            $ok = $this->post(['channels' => $chunk, 'event' => $event, 'data' => $data]) && $ok;
        }
        return $ok;
    }

    /** @param array<string, mixed> $body */
    private function post(array $body): bool
    {
        $ch = curl_init(rtrim($this->url, '/') . '/publish');
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Authorization: Bearer ' . $this->publishSecret],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT_MS => (int)($this->timeoutSeconds * 1000),
            CURLOPT_TIMEOUT_MS => (int)($this->timeoutSeconds * 1000),
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ]);
        $response = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);
        curl_close($ch);
        if ($response === false || $status !== 200) {
            error_log('realtime publish: ' . ($error !== '' ? $error : 'HTTP ' . $status));
            return false;
        }
        return true;
    }

    private static function base64url(string $value): string
    {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }
}
