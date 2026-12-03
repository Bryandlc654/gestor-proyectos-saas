<?php

namespace Tests\Unit;

use App\Service\NpsService;
use PHPUnit\Framework\TestCase;

final class NpsScoreTest extends TestCase
{
    public function testCategories(): void
    {
        $this->assertSame('detractor', NpsService::category(0));
        $this->assertSame('detractor', NpsService::category(6));
        $this->assertSame('passive', NpsService::category(7));
        $this->assertSame('passive', NpsService::category(8));
        $this->assertSame('promoter', NpsService::category(9));
        $this->assertSame('promoter', NpsService::category(10));
    }

    public function testComputeScore(): void
    {
        $this->assertNull(NpsService::compute([])['nps']);
        $this->assertSame(100, NpsService::compute([10, 9])['nps']);
        $this->assertSame(-100, NpsService::compute([0, 6])['nps']);
        $this->assertSame(0, NpsService::compute([10, 9, 8, 3, 0])['nps']);
        $summary = NpsService::compute([10, 10, 7]);
        $this->assertSame(67, $summary['nps']);
        $this->assertSame(2, $summary['promoters']);
        $this->assertSame(1, $summary['passives']);
        $this->assertSame(3, $summary['responses']);
    }
}
