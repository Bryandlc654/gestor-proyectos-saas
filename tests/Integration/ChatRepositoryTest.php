<?php

namespace Tests\Integration;

use App\Repository\AgencyRepository;
use App\Repository\ChatRepository;
use App\Repository\ConnectionRepository;
use App\Repository\ProjectRepository;
use App\Repository\ProjectShareRepository;
use DomainException;

/**
 * Chat: reglas de acceso por tipo de canal, no leídos, mensajes directos y paginación.
 * Datos demo: agencia 1 (1 admin, 2 PM, 3 colaboradora, 4 cliente) y agencia 2 (5 admin, 6 colaborador).
 */
final class ChatRepositoryTest extends DatabaseTestCase
{
    private function chat(): ChatRepository
    {
        return new ChatRepository(static::$db);
    }

    /** @return array<int, string> nivel de acceso por proyecto visible */
    private function levels(array $user): array
    {
        $projects = new ProjectRepository(static::$db);
        $levels = [];
        foreach ($projects->accessContexts($projects->visibleProjectIds($user['id'], $user['role']), $user['id'], $user['role']) as $id => $context) {
            $levels[(int)$id] = (string)$context['level'];
        }
        return $levels;
    }

    private function access(int $channelId, array $user, int $agencyId): string
    {
        $chat = $this->chat();
        return $chat->access($chat->find($channelId), $user['id'], $user['role'], $agencyId, $this->levels($user));
    }

    protected function tearDown(): void
    {
        static::$db?->exec('DELETE FROM chat_channels');
        static::$db?->exec('DELETE FROM project_shares');
        static::$db?->exec('DELETE FROM agency_connections');
    }

    public function testPublicChannelIsForTheWholeTeamButNeverClientsOrOtherAgencies(): void
    {
        $id = $this->chat()->createChannel(1, self::PM['id'], 'public', '#General', 'Todo el equipo');

        $this->assertSame('General', $this->chat()->find($id)['name'], 'Se quita la almohadilla');
        $this->assertSame('write', $this->access($id, self::COLABORADOR, 1));
        $this->assertSame('write', $this->access($id, self::ADMIN, 1));
        $this->assertSame('none', $this->access($id, self::CLIENTE, 1), 'Los clientes no entran al chat');
        $this->assertSame('none', $this->access($id, self::ADMIN_B, 2), 'Otra agencia no ve el canal');
    }

    public function testChannelNamesAreUniquePerAgencyIgnoringCaseAndAccents(): void
    {
        $this->chat()->createChannel(1, self::ADMIN['id'], 'public', 'Diseño', null);
        $this->chat()->createChannel(2, self::ADMIN_B['id'], 'public', 'Diseño', null);

        $this->expectException(DomainException::class);
        $this->chat()->createChannel(1, self::PM['id'], 'private', 'diseno', null);
    }

    public function testPrivateChannelOnlyForMembersAndClientsAreNeverAdded(): void
    {
        $chat = $this->chat();
        $id = $chat->createChannel(1, self::PM['id'], 'private', 'Dirección', null, [self::ADMIN['id'], self::CLIENTE['id'], self::ADMIN_B['id']]);

        $this->assertSame('write', $this->access($id, self::ADMIN, 1));
        $this->assertSame('none', $this->access($id, self::COLABORADOR, 1), 'Sin invitación no se ve');
        $this->assertSame([self::PM['id'], self::ADMIN['id']], array_column($chat->members($id), 'id'), 'El dueño primero; ni clientes ni otras agencias');
        $this->assertTrue($chat->isOwner($id, self::PM['id']));

        $this->assertSame(1, $chat->addMembers($id, 1, [self::COLABORADOR['id'], self::COLABORADOR['id']]));
        $this->assertSame('write', $this->access($id, self::COLABORADOR, 1));
        $chat->leave($id, self::COLABORADOR['id']);
        $this->assertSame('none', $this->access($id, self::COLABORADOR, 1));
    }

    public function testDirectMessagesAreReusedAndOnlyForTheTwoPeople(): void
    {
        $chat = $this->chat();
        $id = $chat->openDirect(1, self::ADMIN['id'], self::COLABORADOR['id']);

        $this->assertSame($id, $chat->openDirect(1, self::COLABORADOR['id'], self::ADMIN['id']), 'La misma conversación desde los dos lados');
        $this->assertSame('write', $this->access($id, self::COLABORADOR, 1));
        $this->assertSame('none', $this->access($id, self::PM, 1));

        $channels = $chat->channelsFor(self::COLABORADOR['id'], 1, []);
        $this->assertSame('Administrador Demo', $channels[0]['dmUserName']);
    }

    public function testDirectMessagesRejectClientsOtherAgenciesAndYourself(): void
    {
        foreach ([self::CLIENTE['id'], self::ADMIN_B['id'], self::ADMIN['id']] as $other) {
            try {
                $this->chat()->openDirect(1, self::ADMIN['id'], $other);
                $this->fail("Debió rechazar el directo con el usuario {$other}");
            } catch (DomainException) {
                $this->addToAssertionCount(1);
            }
        }
    }

    public function testProjectChannelFollowsProjectAccessAndSharedGuestsLevel(): void
    {
        $chat = $this->chat();
        $id = $chat->ensureProjectChannel(1);
        $this->assertSame($id, $chat->ensureProjectChannel(1), 'Uno por proyecto');

        $this->assertSame('write', $this->access($id, self::ADMIN, 1));
        $this->assertSame('none', $this->access($id, self::ADMIN_B, 2), 'Sin compartir, otra agencia no lo ve');

        // Compartido con la agencia 2: "ver" = solo lectura; "colaborar" = puede escribir
        $connections = new ConnectionRepository(static::$db, new AgencyRepository(static::$db));
        $connections->request(1, 'NRTE-6789', self::ADMIN['id']);
        $connections->accept((int)$connections->forAgency(2)['incoming'][0]['id'], 2);
        $shares = new ProjectShareRepository(static::$db, $connections);
        $shares->share(1, 1, 2, 'view', self::ADMIN['id']);
        $this->assertSame('read', $this->access($id, self::ADMIN_B, 2));

        static::$db->exec("UPDATE project_shares SET access = 'collaborate'");
        $this->assertSame('write', $this->access($id, self::ADMIN_B, 2));
        $this->assertSame('none', $this->access($id, self::CLIENTE, 1));
    }

    public function testUnreadCountsOthersMessagesAndReadingNeverGoesBack(): void
    {
        $chat = $this->chat();
        $id = $chat->createChannel(1, self::ADMIN['id'], 'public', 'General', null);
        $chat->join($id, self::COLABORADOR['id']);

        $first = $chat->addMessage($id, self::ADMIN['id'], '<p>Hola</p>', 'html');
        $second = $chat->addMessage($id, self::ADMIN['id'], '<p>¿Qué tal?</p>', 'html');
        $chat->addMessage($id, self::COLABORADOR['id'], '<p>Bien</p>', 'html');

        $unread = static fn(int $userId): int => $chat->channelsFor($userId, 1, [])[0]['unread'];
        $this->assertSame(0, $unread(self::COLABORADOR['id']), 'Al escribir, lo anterior queda leído');
        $this->assertSame(1, $unread(self::ADMIN['id']), 'El autor no cuenta lo suyo');
        $this->assertSame(0, $unread(self::PM['id']), 'En un público sin unirse no hay no leídos');

        $chat->join($id, self::PM['id']);
        $this->assertSame(0, $unread(self::PM['id']), 'Al unirse, lo anterior no cuenta');
        $chat->addMessage($id, self::ADMIN['id'], '<p>Nuevo</p>', 'html');
        $this->assertSame(1, $unread(self::PM['id']));

        $chat->markRead($id, self::ADMIN['id'], $chat->lastMessageId($id));
        $chat->markRead($id, self::ADMIN['id'], $first);
        $this->assertSame(0, $unread(self::ADMIN['id']), 'Marcar un mensaje anterior no hace retroceder');
        $this->assertGreaterThan($first, $second);
    }

    public function testMessagesPaginateBackwardsAndForwards(): void
    {
        $chat = $this->chat();
        $id = $chat->createChannel(1, self::ADMIN['id'], 'public', 'Historial', null);
        $ids = [];
        for ($i = 1; $i <= 60; $i++) {
            $ids[] = $chat->addMessage($id, self::ADMIN['id'], "<p>{$i}</p>", 'html');
        }

        $latest = $chat->messages($id);
        $this->assertCount(ChatRepository::PAGE_SIZE, $latest);
        $this->assertSame(end($ids), (int)end($latest)['id'], 'Los últimos, en orden de llegada');

        $older = $chat->messages($id, (int)$latest[0]['id']);
        $this->assertCount(10, $older);
        $this->assertSame($ids[0], (int)$older[0]['id']);

        $newer = $chat->messages($id, null, $ids[57]);
        $this->assertSame([$ids[58], $ids[59]], array_map(static fn(array $m): int => (int)$m['id'], $newer));
        $this->assertSame(60, $chat->recentCount(self::ADMIN['id']));
    }

    public function testArchivedChannelsDisappearForEveryone(): void
    {
        $chat = $this->chat();
        $id = $chat->createChannel(1, self::ADMIN['id'], 'public', 'Temporal', null);
        $chat->archive($id);

        $this->assertSame('none', $this->access($id, self::ADMIN, 1));
        $this->assertSame([], $chat->channelsFor(self::ADMIN['id'], 1, []));
    }

    public function testEditedAndDeletedMessages(): void
    {
        $chat = $this->chat();
        $id = $chat->createChannel(1, self::ADMIN['id'], 'public', 'Ediciones', null);
        $chat->join($id, self::PM['id']);
        $first = $chat->addMessage($id, self::ADMIN['id'], '<p>Hola</p>', 'html');
        $second = $chat->addMessage($id, self::ADMIN['id'], '<p>Borrame</p>', 'html');

        $this->assertNull($chat->findMessage($first)['edited_at']);
        $chat->updateMessage($first, '<p>Hola a todos</p>', 'html');
        $edited = $chat->findMessage($first);
        $this->assertSame('<p>Hola a todos</p>', $edited['content']);
        $this->assertNotNull($edited['edited_at']);

        $this->assertSame(2, $this->unreadFor($id, self::PM['id']));
        $chat->deleteMessage($second);
        $this->assertNotNull($chat->findMessage($second)['deleted_at'], 'Queda registrado');
        $this->assertSame([$first], array_map(static fn(array $m): int => (int)$m['id'], $chat->messages($id)), 'No se muestra');
        $this->assertSame(1, $this->unreadFor($id, self::PM['id']), 'Un mensaje borrado no cuenta como no leído');

        $chat->updateMessage($second, '<p>Revivido</p>', 'html');
        $this->assertSame('<p>Borrame</p>', $chat->findMessage($second)['content'], 'Un mensaje borrado ya no se edita');
    }

    public function testAttachmentsAreGroupedByMessageAndKnowIfTheMessageWasDeleted(): void
    {
        $chat = $this->chat();
        $id = $chat->createChannel(1, self::ADMIN['id'], 'public', 'Archivos', null);
        $withFiles = $chat->addMessage($id, self::ADMIN['id'], '', 'html');
        $plain = $chat->addMessage($id, self::ADMIN['id'], '<p>Sin archivos</p>', 'html');
        $a = $chat->addAttachment($withFiles, $id, self::ADMIN['id'], ['stored_name' => 'aaa.pdf', 'original_name' => 'brief.pdf', 'size' => 1200, 'mime' => 'application/pdf']);
        $chat->addAttachment($withFiles, $id, self::ADMIN['id'], ['stored_name' => 'bbb.png', 'original_name' => 'logo.png', 'size' => 300, 'mime' => 'image/png']);

        $grouped = $chat->attachmentsFor([$withFiles, $plain]);
        $this->assertSame(['brief.pdf', 'logo.png'], array_column($grouped[$withFiles], 'name'));
        $this->assertArrayNotHasKey($plain, $grouped);
        $this->assertSame([], $chat->attachmentsFor([]));

        $file = $chat->findAttachment($a);
        $this->assertSame($id, (int)$file['channel_id']);
        $this->assertNull($file['message_deleted_at']);
        $chat->deleteMessage($withFiles);
        $this->assertNotNull($chat->findAttachment($a)['message_deleted_at'], 'El adjunto de un mensaje borrado deja de servirse');
        $this->assertNull($chat->findAttachment(999999));
    }

    private function unreadFor(int $channelId, int $userId): int
    {
        foreach ($this->chat()->channelsFor($userId, 1, []) as $channel) {
            if ($channel['id'] === $channelId) {
                return (int)$channel['unread'];
            }
        }
        return -1;
    }
}
