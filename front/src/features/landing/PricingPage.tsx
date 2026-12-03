// Página de precios de Vértice ERP (/precios). Se prerenderiza como HTML estático (sin JS).
// Keyword: "precio sistema ERP" / "cuánto cuesta un sistema de facturación electrónica".
// Planes y reglas en products.ts (ERP_PLANS, ERP_PLAN_FEATURES, ERP_PLAN_RULES): solo condiciones confirmadas por gerencia.
import { ArrowRight, ArrowUpRight, Check, Info, Minus } from 'lucide-react';
import {
  ERP_DEMO_EXTERNAL, ERP_DEMO_HREF, ERP_INVOICING_PRICE, ERP_PLAN_FEATURES, ERP_PLAN_RULES, ERP_PLANS, ERP_PRICE_ANSWER, ERP_PRICE_FROM, type PlanValue,
} from './products';
import { SOLUTION_ERP_SECTORS, solutionHref } from './solution-data';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import './landing.css';

export const PRICING_TITLE = `Precios de Vértice ERP: planes desde S/ ${ERP_PRICE_FROM} al mes | Vértice ERP`;
export const PRICING_DESCRIPTION = `Planes de Vértice ERP desde S/ ${ERP_PRICE_FROM} al mes con IGV. Facturación electrónica SUNAT incluida en el Plan Full (S/ ${ERP_INVOICING_PRICE}). Compara módulos.`;

export const PRICING_FAQS: { q: string; a: string }[] = [
  { q: '¿Cuánto cuesta Vértice ERP?', a: ERP_PRICE_ANSWER },
  { q: '¿Los precios incluyen IGV?', a: 'Sí. Todos los precios están en soles e incluyen el IGV.' },
  { q: '¿Qué plan incluye la facturación electrónica SUNAT?', a: `El Plan Full (S/ ${ERP_INVOICING_PRICE} al mes). Incluye la emisión de facturas, boletas, notas de crédito y débito y guías de remisión electrónicas a través de Nubefact, con comprobantes ilimitados.` },
  { q: '¿Hay permanencia mínima?', a: 'Sí, 3 meses en todos los planes. Después la renovación es mensual y automática, con aviso de 15 días.' },
  { q: '¿Puedo cambiar de plan?', a: 'Puedes subir de plan en cualquier momento sin reiniciar la permanencia. Para bajar de plan, deben haber pasado los 3 primeros meses.' },
  { q: '¿Hay descuento por pago anual?', a: 'Sí. Con el pago anual pagas 11 meses y el mes 12 es gratis.' },
  { q: '¿La demo tiene costo?', a: 'No. La demo es gratis y sin compromiso: revisamos tus procesos y te recomendamos el plan que te conviene.' },
];

const ext = ERP_DEMO_EXTERNAL ? { target: '_blank', rel: 'noopener noreferrer' } : {};
const money = (n: number) => n.toLocaleString('en-US');

function Cell({ value }: { value: PlanValue }) {
  if (value === true) return <Check className="mx-auto h-4 w-4 text-emerald-500" aria-label="Incluido" />;
  if (value === false) return <Minus className="mx-auto h-4 w-4 text-slate-300" aria-label="No incluido" />;
  return <span className="text-xs text-navy-950">{value}</span>;
}

export function PricingPage() {
  return (
    <div id="top" className="vx-root min-h-screen">
      <SiteHeader product="erp" />
      <main>
        <div className="vx-noise relative isolate overflow-hidden pb-16 pt-32 sm:pt-40">
          <div className="vx-dots absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_top,#000_30%,transparent_75%)]" />
          <div className="vx-aurora -z-10 left-[-10%] top-[-15%] h-[480px] w-[480px] bg-brand-200" />
          <div className="vx-aurora -z-10 right-[-12%] top-[5%] h-[420px] w-[420px] bg-cyan-200" />
          <section className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <nav aria-label="Ruta" className="vx-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
                <a href="/" className="hover:text-brand-600">Vértice ERP</a> <span className="mx-1.5">/</span> <span className="text-brand-600">Precios</span>
              </nav>
              <h1 className="vx-display mx-auto mt-6 max-w-3xl text-[2.4rem] font-bold leading-[1.04] text-navy-950 sm:text-6xl">Planes y precios de Vértice ERP</h1>
              <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-slate-500 sm:text-lg">
                Precios en soles, IGV incluido. La facturación electrónica SUNAT viene integrada en el Plan Full.
              </p>
            </div>

            <ul className="mt-12 grid gap-5 lg:grid-cols-3">
              {ERP_PLANS.map((p) => (
                <li key={p.id} className={`relative flex flex-col rounded-[2rem] border bg-white p-7 ${p.highlight ? 'border-brand-400 shadow-[0_40px_80px_-40px_rgb(21_115_255/.55)] ring-1 ring-brand-300' : 'border-slate-200 shadow-sm'}`}>
                  {p.highlight && <span className="absolute -top-3 left-7 rounded-full bg-gradient-to-r from-brand-600 to-cyan-500 px-3 py-1 text-[11px] font-semibold text-white">Con facturación SUNAT</span>}
                  <h2 className="vx-display text-2xl font-bold text-navy-950">Plan {p.name}</h2>
                  <p className="mt-1 text-sm text-slate-500">{p.tagline}</p>
                  <p className="mt-6 flex items-end gap-2 text-navy-950">
                    <span className="vx-display text-5xl font-bold leading-none">S/ {p.monthly}</span>
                    <span className="pb-1 text-sm text-slate-500">al mes</span>
                  </p>
                  <p className="mt-2 text-xs text-slate-500">IGV incluido · o S/ {money(p.annual)} al año (1 mes gratis)</p>
                  <ul className="mt-6 flex-1 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-navy-950">
                    <li className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />{p.users}</li>
                    <li className="flex gap-2.5">
                      {p.invoicing ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> : <Minus className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />}
                      <span className={p.invoicing ? '' : 'text-slate-400'}>{p.invoicing ? 'Facturas, boletas, notas y guías SUNAT ilimitadas' : 'Sin facturación electrónica'}</span>
                    </li>
                    <li className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />{p.support}</li>
                  </ul>
                  <a href={ERP_DEMO_HREF} {...ext} className={`group mt-7 flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition ${p.highlight ? 'bg-navy-950 text-white hover:bg-brand-600' : 'border border-slate-300 text-navy-950 hover:border-navy-950'}`}>
                    Quiero el Plan {p.name} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="border-y border-slate-200 bg-white py-20">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <h2 className="vx-display text-3xl font-bold text-navy-950 sm:text-4xl">Qué incluye cada plan</h2>
            <div className="mt-8 overflow-x-auto rounded-3xl border border-slate-200">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-4 font-semibold sm:px-6">Módulo o función</th>
                    {ERP_PLANS.map((p) => <th key={p.id} scope="col" className="w-28 px-2 py-4 text-center font-semibold text-navy-950">{p.name}<span className="block font-normal text-slate-400">S/ {p.monthly}</span></th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ERP_PLAN_FEATURES.map((f) => (
                    <tr key={f.label}>
                      <th scope="row" className="px-4 py-3.5 font-medium text-navy-950 sm:px-6">{f.label}</th>
                      {f.values.map((v, i) => <td key={i} className="px-2 py-3.5 text-center"><Cell value={v} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-8 rounded-3xl bg-slate-50 p-6 ring-1 ring-slate-200">
              <p className="flex items-center gap-2 text-sm font-semibold text-navy-950"><Info className="h-4 w-4 text-brand-600" /> Condiciones</p>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-600 marker:text-brand-500">
                {ERP_PLAN_RULES.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
          </div>
        </section>

        <section className="py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="vx-display text-3xl font-bold text-navy-950">Preguntas sobre precios</h2>
            <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
              {PRICING_FAQS.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 [&::-webkit-details-marker]:hidden">
                    <h3 className="vx-display text-lg font-bold text-navy-950">{f.q}</h3>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 text-lg text-navy-950 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-slate-500 sm:text-base">{f.a}</p>
                </details>
              ))}
            </div>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <a href={ERP_DEMO_HREF} {...ext} className="group inline-flex items-center gap-2 rounded-full bg-navy-950 px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-brand-600">
                Solicitar demo gratis <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
              </a>
              <span className="text-sm text-slate-500">Te recomendamos el plan según tus procesos.</span>
            </div>
            <h2 className="vx-display mt-14 text-xl font-bold text-navy-950">Vértice ERP para tu rubro</h2>
            <ul className="mt-5 grid gap-2 sm:grid-cols-2">
              {SOLUTION_ERP_SECTORS.map((s) => (
                <li key={s.slug}>
                  <a href={solutionHref(s.slug)} className="group flex items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-navy-950 ring-1 ring-slate-200 transition hover:text-brand-700">
                    {s.name} <ArrowUpRight className="h-4 w-4 transition group-hover:rotate-45" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
