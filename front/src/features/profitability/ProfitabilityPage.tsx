import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, BarChart3, Target, TrendingUp, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorState, Select, Skeleton } from '../../components/ui';
import { CleanButton, CleanCard as Card, Pill, SearchField, cleanButtonClass, type PillTone } from '../../components/clean';
import { apiGet } from '../../lib/api';
import { formatTotals } from '../../lib/format';
import type { ProfitabilityData } from '../../types';

const STATUS_LABELS: Record<string, string> = {
  activo: 'Activo',
  en_espera: 'En espera',
  completado: 'Completado',
};

const STATUS_TONES: Record<string, PillTone> = {
  activo: 'emerald',
  en_espera: 'amber',
  completado: 'slate',
};

export function ProfitabilityPage() {
  const [status, setStatus] = useState('todos');
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('search') ?? '');
  const [sort, setSort] = useState('margin');
  const [page, setPage] = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ['profitability', status, search, sort, page],
    queryFn: () => apiGet<ProfitabilityData>('profitability.php', { status, search, sort, page }),
  });

  if (isLoading) return <div className="space-y-4">{Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-24" />)}</div>;
  if (error || !data) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar la rentabilidad.'} />;

  const totals = data.totals;

  const costs: Record<string, number> = {};
  [totals.direct_expenses, totals.collaborator_payments].forEach((map) => {
    Object.entries(map).forEach(([currency, amount]) => {
      costs[currency] = (costs[currency] ?? 0) + amount;
    });
  });

  const filtered = search !== '' || status !== 'todos';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Rentabilidad</h1>
          <p className="mt-1 text-sm text-slate-500">Cuánto gana la agencia con cada proyecto</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/finance" className={`${cleanButtonClass('secondary', 'sm')} hidden sm:inline-flex`}>
            <Wallet className="h-3.5 w-3.5" />
            Cobros y pagos
          </Link>
          <Link to="/reports" className={`${cleanButtonClass('secondary', 'sm')} hidden sm:inline-flex`}>
            <BarChart3 className="h-3.5 w-3.5" />
            Reportes
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card className="space-y-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Presupuesto inicial</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Target className="h-4 w-4" /></span>
          </div>
          <p className="text-xl font-semibold leading-none tracking-tight tabular-nums text-slate-900">{formatTotals(totals.budget)}</p>
          <span className="text-xs text-slate-500">{totals.project_count} proyectos</span>
        </Card>

        <Card className="space-y-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Ingresos asociados</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><ArrowDownLeft className="h-4 w-4" /></span>
          </div>
          <p className="text-xl font-semibold leading-none tracking-tight tabular-nums text-slate-900">{formatTotals(totals.income)}</p>
          <span className="text-xs text-slate-500">Facturado (sin anuladas)</span>
        </Card>

        <Card className="space-y-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Costos totales</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><ArrowUpRight className="h-4 w-4" /></span>
          </div>
          <p className="text-xl font-semibold leading-none tracking-tight tabular-nums text-slate-900">{formatTotals(costs)}</p>
          <span className="text-xs text-slate-500">Gastos directos + colaboradores</span>
        </Card>

        <Card className="space-y-2 p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Margen</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><TrendingUp className="h-4 w-4" /></span>
          </div>
          <p className={`text-xl font-semibold leading-none tracking-tight tabular-nums ${data.hasNegativeMargin ? 'text-rose-600' : 'text-emerald-600'}`}>{formatTotals(totals.margin)}</p>
          <span className="text-xs text-slate-500">
            {totals.positive_margin_projects} con margen positivo
            {totals.negative_margin_projects > 0 ? ` · ${totals.negative_margin_projects} con pérdida` : ''}
          </span>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <Card className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="text-xs font-medium text-slate-500">Dinero cobrado</span>
          <span className="text-sm font-semibold tabular-nums text-emerald-700">{formatTotals(totals.collected)}</span>
        </Card>
        <Card className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="text-xs font-medium text-slate-500">Dinero pendiente</span>
          <span className="text-sm font-semibold tabular-nums text-amber-700">{formatTotals(totals.pending)}</span>
        </Card>
        <Card className="col-span-2 flex items-center justify-between gap-3 px-4 py-3 lg:col-span-1">
          <span className="text-xs font-medium text-slate-500">Pagos a colaboradores</span>
          <span className="text-sm font-semibold tabular-nums text-violet-700">{formatTotals(totals.collaborator_payments)}</span>
        </Card>
      </div>

      <Card className="p-4">
        <form className="flex w-full flex-col gap-3 md:flex-row md:items-center" onSubmit={(event) => event.preventDefault()}>
          <SearchField value={search} onChange={(value) => { setSearch(value); setPage(1); }} placeholder="Buscar proyecto..." className="w-full flex-1" />
          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
            <Select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filtrar por estado" className="h-9 rounded-full border-slate-200 bg-white">
              <option value="todos">Todos los estados</option>
              {Object.entries(STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </Select>
            <Select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }} aria-label="Ordenar proyectos" className="h-9 rounded-full border-slate-200 bg-white">
              <option value="margin">Mayor margen</option>
              <option value="income">Mayores ingresos</option>
              <option value="budget">Mayor presupuesto</option>
              <option value="name">Nombre A-Z</option>
            </Select>
            {filtered && (
              <CleanButton variant="ghost" size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => { setSearch(''); setStatus('todos'); setPage(1); }}>Limpiar</CleanButton>
            )}
          </div>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Rentabilidad por proyecto</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600">{data.totalRows}</span>
          </div>
          <p className="text-xs text-slate-500">Margen = ingresos − gastos directos − pagos a colaboradores (comprometidos)</p>
        </div>

        {data.rows.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><TrendingUp className="h-5 w-5" /></span>
            <h3 className="mt-3 text-sm font-semibold text-slate-900">{filtered ? 'No hay proyectos que coincidan' : 'Todavía no hay proyectos para analizar'}</h3>
            <p className="mt-1 text-xs text-slate-500">{filtered ? 'Prueba con otro estado o término de búsqueda.' : 'Cuando tengas proyectos con facturas o gastos, aquí verás su margen.'}</p>
            {filtered && <CleanButton variant="secondary" size="sm" className="mt-4" onClick={() => { setSearch(''); setStatus('todos'); setPage(1); }}>Ver todos</CleanButton>}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1120px] text-left text-xs text-slate-600">
                <thead className="border-b border-slate-100 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="min-w-[190px] px-4 py-3">Proyecto</th>
                    <th className="px-3 py-3 text-right"><button type="button" onClick={() => { setSort('budget'); setPage(1); }} className="transition hover:text-brand-600">Presupuesto</button></th>
                    <th className="px-3 py-3 text-right"><button type="button" onClick={() => { setSort('income'); setPage(1); }} className="transition hover:text-brand-600">Ingresos</button></th>
                    <th className="px-3 py-3 text-right">Gastos directos</th>
                    <th className="px-3 py-3 text-right">Colaboradores</th>
                    <th className="px-3 py-3 text-right">Cobrado</th>
                    <th className="px-3 py-3 text-right">Pendiente</th>
                    <th className="px-3 py-3 text-right"><button type="button" onClick={() => { setSort('margin'); setPage(1); }} className="transition hover:text-brand-600">Margen</button></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.rows.map((row) => {
                    const metrics = row.metrics;
                    const marginPositive = metrics.margin_project >= 0;
                    return (
                      <tr key={row.id} className="transition hover:bg-slate-50/60">
                        <td className="px-4 py-3.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: row.color }} />
                            <div className="min-w-0">
                              <Link to={`/projects/${row.id}?tab=finanzas`} className="block max-w-[190px] truncate font-medium text-slate-900 transition hover:text-brand-600" title={row.name}>{row.name}</Link>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <Pill tone={STATUS_TONES[row.status] ?? 'slate'}>{STATUS_LABELS[row.status] ?? row.status}</Pill>
                                <span className="font-mono text-xs text-slate-500">{metrics.currency}</span>
                                {metrics.has_other_currencies && <span className="text-xs text-amber-600" title="Hay importes en otras monedas agrupados por moneda, sin conversión">· varias monedas</span>}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-medium tabular-nums text-slate-700">{formatTotals(metrics.budget_by_currency)}</td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-semibold tabular-nums text-slate-900">{formatTotals(metrics.income)}</td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right tabular-nums text-rose-600">{formatTotals(metrics.direct_expenses)}</td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right tabular-nums text-violet-600">{formatTotals(metrics.collaborator_payments)}</td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right tabular-nums text-emerald-700">{formatTotals(metrics.collected)}</td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right tabular-nums text-amber-700">{formatTotals(metrics.pending)}</td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right">
                          <div className={`font-semibold tabular-nums ${marginPositive ? 'text-emerald-600' : 'text-rose-600'}`}>{formatTotals(metrics.margin)}</div>
                          {metrics.margin_percent !== null && (
                            <div className={`text-xs font-medium tabular-nums ${marginPositive ? 'text-emerald-600/80' : 'text-rose-600/80'}`}>{metrics.margin_percent.toFixed(1).replace('.', ',')}%</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-5 pb-5 pt-4">
              <PaginationControls pagination={data.pagination} onChange={setPage} />
            </div>
          </>
        )}
      </Card>

      <p className="text-xs text-slate-500">Los importes se agrupan por moneda y no se convierten entre divisas. El margen principal usa la moneda del proyecto. El margen usa los ingresos facturados (no solo lo cobrado) y los costos comprometidos; las facturas y gastos anulados no se incluyen.</p>
    </div>
  );
}

function PaginationControls({
  pagination,
  onChange,
}: {
  pagination: ProfitabilityData['pagination'];
  onChange: (page: number) => void;
}) {
  if (pagination.pages <= 1) return null;

  const pages = Array.from(new Set([1, pagination.page - 1, pagination.page, pagination.page + 1, pagination.pages]))
    .filter((value) => value >= 1 && value <= pagination.pages)
    .sort((a, b) => a - b);

  return (
    <nav className="mt-2 flex flex-col items-center justify-between gap-3 sm:flex-row" aria-label="Paginación">
      <p className="text-xs text-slate-500">Mostrando <strong className="font-medium tabular-nums text-slate-800">{(pagination.page - 1) * pagination.perPage + 1}–{Math.min(pagination.page * pagination.perPage, pagination.total)}</strong> de <strong className="font-medium tabular-nums text-slate-800">{pagination.total}</strong></p>
      <div className="flex items-center gap-1">
        {pagination.page > 1 && <button type="button" onClick={() => onChange(pagination.page - 1)} className={cleanButtonClass('ghost', 'sm')} aria-label="Página anterior">←</button>}
        {pages.map((value, index) => (
          <span key={value} className="flex items-center gap-1">
            {index > 0 && value - pages[index - 1] > 1 && <span className="px-1.5 text-xs text-slate-500">…</span>}
            {value === pagination.page
              ? <span className={cleanButtonClass('primary', 'sm')} aria-current="page">{value}</span>
              : <button type="button" onClick={() => onChange(value)} className={cleanButtonClass('ghost', 'sm')}>{value}</button>}
          </span>
        ))}
        {pagination.page < pagination.pages && <button type="button" onClick={() => onChange(pagination.page + 1)} className={cleanButtonClass('ghost', 'sm')} aria-label="Página siguiente">→</button>}
      </div>
    </nav>
  );
}
