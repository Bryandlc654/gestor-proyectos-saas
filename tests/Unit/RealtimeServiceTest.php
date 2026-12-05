<?php

namespace Tests\Unit;

use App\Service\RealtimeService;
use PHPUnit\Framework\TestCase;

final class RealtimeServiceTest extends TestCase
{
    private const JWT_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
    private const PUBLISH_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210';

    public function testTokenIsAValidHs256JwtWithUserChannelsAndExpiry(): void
    {
        $service = new RealtimeService('https://realtime.example.com', self::JWT_SECRET, self::PUBLISH_SECRET);
        $token = $service->token(7, ['user.7', 'chat.3', 'chat.3'], 600, 1_000_000);

        [$header, $payload, $signature] = explode('.', $token);
        $decode = static fn(string $part): array => json_decode(base64_decode(strtr($part, '-_', '+/')), true);

        $this->assertSame(['alg' => 'HS256', 'typ' => 'JWT'], $decode($header));
        $this->assertSame(['sub' => 7, 'ch' => ['user.7', 'chat.3'], 'iat' => 1_000_000, 'exp' => 1_000_600], $decode($payload));
        $expected = rtrim(strtr(base64_encode(hash_hmac('sha256', "{$header}.{$payload}", self::JWT_SECRET, true)), '+/', '-_'), '=');
        $this->assertSame($expected, $signature);
        $this->assertStringNotContainsString('=', $token, 'base64url sin relleno');
    }

    public function testTokenNeverCarriesMoreThanTheChannelLimit(): void
    {
        $service = new RealtimeService('https://realtime.example.com', self::JWT_SECRET, self::PUBLISH_SECRET);
        $channels = array_map(static fn(int $i): string => "chat.{$i}", range(1, 250));
        $payload = json_decode(base64_decode(strtr(explode('.', $service->token(1, $channels))[1], '-_', '+/')), true);

        $this->assertCount(RealtimeService::MAX_CHANNELS, $payload['ch']);
    }

    public function testDisabledWithoutUrlOrShortSecretsAndPublishIsANoop(): void
    {
        $this->assertFalse((new RealtimeService('', self::JWT_SECRET, self::PUBLISH_SECRET))->enabled());
        $this->assertFalse((new RealtimeService('https://x', 'corta', self::PUBLISH_SECRET))->enabled());
        $this->assertFalse((new RealtimeService('', self::JWT_SECRET, self::PUBLISH_SECRET))->publish(['chat.1'], 'message.created'));
    }

    public function testSocketUrlUsesWebSocketScheme(): void
    {
        $service = new RealtimeService('https://realtime.example.com/', self::JWT_SECRET, self::PUBLISH_SECRET);
        $this->assertSame('wss://realtime.example.com/ws', $service->socketUrl());
        $this->assertSame('chat.5', RealtimeService::chatChannel(5));
        $this->assertSame('user.9', RealtimeService::userChannel(9));
    }
}
