<?php

namespace App\Security;

use RuntimeException;

/**
 * Cifrado autenticado de secretos (AES-256-GCM) con anillo de claves versionado.
 *
 * - La clave nunca se guarda en la base de datos: llega desde VAULT_KEY (.env o variable del servidor).
 * - Cada texto cifrado guarda la versión de la clave con la que se cifró; las claves anteriores
 *   (VAULT_PREVIOUS_KEYS) solo se usan para descifrar, lo que permite rotar sin cortar el servicio.
 * - El contexto (AAD) ata el secreto a su agencia y campo: un texto cifrado copiado a otra
 *   agencia u otro campo no se puede descifrar.
 *
 * Formato almacenado: base64( nonce[12] | tag[16] | ciphertext ).
 */
final class SecretBox
{
    private const CIPHER = 'aes-256-gcm';
    private const NONCE_BYTES = 12;
    private const TAG_BYTES = 16;
    private const KEY_BYTES = 32;

    /** @param array<int, string> $keys versión => clave binaria de 32 bytes */
    public function __construct(private readonly array $keys, private readonly int $currentVersion)
    {
        if (!isset($keys[$currentVersion])) {
            throw new RuntimeException('La clave actual de la bóveda no está definida.');
        }
        foreach ($keys as $version => $key) {
            if (!is_int($version) || $version < 1 || strlen($key) !== self::KEY_BYTES) {
                throw new RuntimeException('Clave de bóveda no válida (versión ' . $version . ').');
            }
        }
        if (!in_array(self::CIPHER, openssl_get_cipher_methods(), true)) {
            throw new RuntimeException('El servidor no soporta AES-256-GCM.');
        }
    }

    /**
     * Construye el anillo desde el entorno:
     *   VAULT_KEY=base64:<32 bytes en base64>      clave actual (obligatoria)
     *   VAULT_KEY_VERSION=2                         versión de la clave actual (por defecto 1)
     *   VAULT_PREVIOUS_KEYS=1:base64:<...>,...      claves anteriores, solo para descifrar
     *
     * Devuelve null si la bóveda no está configurada.
     */
    public static function fromEnvironment(?string $currentKey, ?string $currentVersion, ?string $previousKeys): ?self
    {
        $currentKey = trim((string)$currentKey);
        if ($currentKey === '') {
            return null;
        }

        $version = (int)($currentVersion ?: 1);
        $keys = [$version => self::decodeKey($currentKey)];

        foreach (array_filter(array_map('trim', explode(',', (string)$previousKeys))) as $pair) {
            [$oldVersion, $oldKey] = array_pad(explode(':', $pair, 2), 2, '');
            if (!ctype_digit($oldVersion) || (int)$oldVersion === $version) {
                throw new RuntimeException('VAULT_PREVIOUS_KEYS tiene un formato no válido (usa version:base64:clave).');
            }
            $keys[(int)$oldVersion] = self::decodeKey($oldKey);
        }

        return new self($keys, $version);
    }

    /** Genera una clave nueva lista para pegar en VAULT_KEY. */
    public static function generateKey(): string
    {
        return 'base64:' . base64_encode(random_bytes(self::KEY_BYTES));
    }

    public function currentVersion(): int
    {
        return $this->currentVersion;
    }

    public function encrypt(string $plaintext, string $context): string
    {
        $nonce = random_bytes(self::NONCE_BYTES);
        $tag = '';
        $ciphertext = openssl_encrypt(
            $plaintext,
            self::CIPHER,
            $this->keys[$this->currentVersion],
            OPENSSL_RAW_DATA,
            $nonce,
            $tag,
            $context,
            self::TAG_BYTES
        );
        if ($ciphertext === false) {
            throw new RuntimeException('No se pudo cifrar el secreto.');
        }

        return base64_encode($nonce . $tag . $ciphertext);
    }

    public function decrypt(string $payload, int $version, string $context): string
    {
        if (!isset($this->keys[$version])) {
            throw new RuntimeException('Falta la clave de la bóveda versión ' . $version . ' (VAULT_PREVIOUS_KEYS).');
        }
        $raw = base64_decode($payload, true);
        if ($raw === false || strlen($raw) < self::NONCE_BYTES + self::TAG_BYTES) {
            throw new RuntimeException('Secreto cifrado dañado.');
        }

        $plaintext = openssl_decrypt(
            substr($raw, self::NONCE_BYTES + self::TAG_BYTES),
            self::CIPHER,
            $this->keys[$version],
            OPENSSL_RAW_DATA,
            substr($raw, 0, self::NONCE_BYTES),
            substr($raw, self::NONCE_BYTES, self::TAG_BYTES),
            $context
        );
        if ($plaintext === false) {
            throw new RuntimeException('No se pudo descifrar el secreto (clave o contexto incorrectos).');
        }

        return $plaintext;
    }

    private static function decodeKey(string $value): string
    {
        $value = trim($value);
        if (str_starts_with($value, 'base64:')) {
            $value = substr($value, 7);
        }
        $key = base64_decode($value, true);
        if ($key === false || strlen($key) !== self::KEY_BYTES) {
            throw new RuntimeException('VAULT_KEY debe ser una clave de 32 bytes en base64 (php database/vault.php --generate-key).');
        }

        return $key;
    }
}
