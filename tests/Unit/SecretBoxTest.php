<?php

namespace Tests\Unit;

use App\Security\SecretBox;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class SecretBoxTest extends TestCase
{
    public function testRoundTripUsesRandomNonce(): void
    {
        $box = SecretBox::fromEnvironment(SecretBox::generateKey(), '1', '');
        $a = $box->encrypt('S3cr3t!ñ', 'ctx');
        $b = $box->encrypt('S3cr3t!ñ', 'ctx');

        $this->assertNotSame($a, $b);
        $this->assertSame('S3cr3t!ñ', $box->decrypt($a, 1, 'ctx'));
    }

    public function testContextIsBound(): void
    {
        $box = SecretBox::fromEnvironment(SecretBox::generateKey(), '1', '');
        $cipher = $box->encrypt('clave', 'vertice-vault|agency:1|field:password');

        $this->expectException(RuntimeException::class);
        $box->decrypt($cipher, 1, 'vertice-vault|agency:2|field:password');
    }

    public function testTamperingIsDetected(): void
    {
        $box = SecretBox::fromEnvironment(SecretBox::generateKey(), '1', '');
        $raw = base64_decode($box->encrypt('clave', 'ctx'));
        $raw[strlen($raw) - 1] = chr(ord($raw[strlen($raw) - 1]) ^ 1);

        $this->expectException(RuntimeException::class);
        $box->decrypt(base64_encode($raw), 1, 'ctx');
    }

    public function testRotationKeepsOldKeysForDecrypt(): void
    {
        $oldKey = SecretBox::generateKey();
        $old = SecretBox::fromEnvironment($oldKey, '1', '');
        $cipher = $old->encrypt('antigua', 'ctx');

        $rotated = SecretBox::fromEnvironment(SecretBox::generateKey(), '2', '1:' . $oldKey);
        $this->assertSame(2, $rotated->currentVersion());
        $this->assertSame('antigua', $rotated->decrypt($cipher, 1, 'ctx'));
    }

    public function testMissingKeyMeansNotConfigured(): void
    {
        $this->assertNull(SecretBox::fromEnvironment('', null, null));
    }

    public function testInvalidKeyIsRejected(): void
    {
        $this->expectException(RuntimeException::class);
        SecretBox::fromEnvironment('base64:' . base64_encode('corta'), '1', '');
    }
}
