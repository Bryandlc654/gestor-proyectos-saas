<?php

namespace Tests\Unit;

use App\Service\RetainerService;
use PHPUnit\Framework\TestCase;

final class RetainerScheduleTest extends TestCase
{
    public function testFirstBillingDate(): void
    {
        $this->assertSame('2026-12-05', RetainerService::firstBillingDate('2026-12-05', 5));
        $this->assertSame('2026-12-05', RetainerService::firstBillingDate('2026-12-01', 5));
        $this->assertSame('2027-01-05', RetainerService::firstBillingDate('2026-12-06', 5));
        $this->assertSame('2026-02-28', RetainerService::firstBillingDate('2026-01-31', 28));
    }

    public function testNextPeriodAndEnd(): void
    {
        $this->assertSame('2027-01-05', RetainerService::nextPeriodStart('2026-12-05', 'monthly', 5));
        $this->assertSame('2027-02-28', RetainerService::nextPeriodStart('2026-11-28', 'quarterly', 28));
        $this->assertSame('2027-12-01', RetainerService::nextPeriodStart('2026-12-01', 'yearly', 1));
        $this->assertSame('2027-01-04', RetainerService::periodEnd('2026-12-05', 'monthly', 5));
        $this->assertSame('2027-11-30', RetainerService::periodEnd('2026-12-01', 'yearly', 1));
    }

    public function testPeriodLabels(): void
    {
        $this->assertSame('Diciembre 2026', RetainerService::periodLabel('2026-12-05', 'monthly'));
        $this->assertSame('Diciembre 2026 – febrero 2027', RetainerService::periodLabel('2026-12-01', 'quarterly'));
    }
}
