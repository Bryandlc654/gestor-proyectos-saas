// Comparativa de Vértice ERP (/comparar/<slug>): Excel, facturador SUNAT… Se prerenderiza como HTML estático (sin JS).
import type { ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, Check, Minus, X } from 'lucide-react';
import type { Support } from './compare-data';
import { ERP_COMPARE_UPDATED, ERP_COMPARISONS, type ErpComparison } from './erp-compare-data';
import { ERP_DEMO_EXTERNAL, ERP_DEMO_HREF, ERP_PRICE_LABEL, PRICING_PATH } from './products';
import { SOLUTION_ERP_FEATURES, solutionHref } from './solution-data';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import './landing.css';

const ext = ERP_DEMO_EXTERNAL ? { target: '_blank', rel: 'noopener noreferrer' } : {};

function Mark({ value, note, strong = false }: { value: Support; note?: string; strong?: boolean }) {
  const icon = value === 'yes' ? <Check className="h-4 w-4" /> : value === 'partial' ? <Minus className="h-4 w-4" /> : <X className="h-3.5 w-3.5" />;
  const tone = value === 'yes'
    ? strong ? 'bg-gradient-to-br from-brand-600 to-cyan-500 text-white' : 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200'
    : value === 'partial' ? 'bg-amber-50 text-amber-600 ring-1 ring-amber-200' : 'bg-white text-slate-300 ring-1 ring-slate-200';
  const label = value === 'yes' ? 'Sí' : value === 'partial' ? 'Parcial' : 'No';
  return (
    <span className="flex flex-col items-center gap-1 text-center">
      <span className={`flex h-8 w-8 items-center justify-center rounded-full ${tone}`} role="img" aria-label={label}>{icon}</span>
      {note && <span className="vx-mono max-w-[9rem] text-[10px] leading-tight text-slate-400">{note}</span>}
    </span>
  );
}

function Section({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 ${className}`}>{children}</section>;
}

export function ErpComparePage({ comparison }: { comparison: ErpComparison }) {
  const c = comparison;
  const others = ERP_COMPARISONS.filter((o) => o.slug !== c.slug);
  return (
    <div id="top" className="vx-root min-h-screen">
      <SiteHeader product="erp" />
      <main>
        <div className="vx-noise relative isolate overflow-hidden pb-14 pt-32 sm:pt-40">
          <div className="vx-dots absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_top,#000_30%,transparent_75%)]" />
          <div className="vx-aurora -z-10 left-[-10%] top-[-15%] h-[480px] w-[480px] bg-brand-200" />
          <Section className="text-center">
            <nav aria-label="Ruta" className="vx-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
              <a href="/" className="hover:text-brand-600">Vértice ERP</a> <span className="mx-1.5">/</span> <span className="text-brand-600">vs {c.name}</span>
            </nav>
            <h1 className="vx-display mx-auto mt-6 max-w-4xl text-[2.4rem] font-bold leading-[1.04] text-navy-950 sm:text-6xl">
              {c.h1Lead} <span className="vx-gradient-text">{c.h1Highlight}</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-slate-500 sm:text-lg">{c.intro}</p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <a href={ERP_DEMO_HREF} {...ext} className="group inline-flex items-center gap-2 rounded-full bg-navy-950 px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-navy-900">
                Solicitar demo
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-cyan-400"><ArrowRight className="h-3.5 w-3.5" /></span>
              </a>
              <a href="#comparativa" className="inline-flex items-center rounded-full border border-slate-300 bg-white/70 px-6 py-3.5 text-sm font-semibold text-navy-950 hover:border-navy-950">Ver comparativa</a>
            </div>
          </Section>
        </div>

        <Section id="comparativa" className="scroll-mt-28 py-12">
          <h2 className="vx-display text-3xl font-bold text-navy-950 sm:text-4xl">Vértice ERP vs {c.name}</h2>
          <div className="mt-8 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-4 font-semibold sm:px-6">Función</th>
                  <th scope="col" className="w-24 px-2 py-4 text-center font-semibold text-navy-950 sm:w-36">Vértice ERP</th>
                  <th scope="col" className="w-24 px-2 py-4 text-center font-semibold sm:w-36">{c.name}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {c.rows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row" className="px-4 py-4 font-medium text-navy-950 sm:px-6">{r.label}</th>
                    <td className="px-2 py-4"><Mark value={r.us} strong /></td>
                    <td className="px-2 py-4"><Mark value={r.them} note={r.note} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="vx-mono mt-3 text-[11px] text-slate-400">Información pública revisada en {ERP_COMPARE_UPDATED}. Vértice ERP: {ERP_PRICE_LABEL.toLowerCase()}.</p>
        </Section>

        <Section className="grid gap-4 py-12 md:grid-cols-2">
          <article className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
            <h2 className="vx-display text-xl font-bold text-navy-950">Te conviene {c.name} si…</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-500">{c.chooseThem.map((t) => <li key={t} className="flex gap-2"><Minus className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />{t}</li>)}</ul>
          </article>
          <article className="rounded-3xl border border-brand-200 bg-gradient-to-br from-white to-brand-50 p-7 shadow-sm">
            <h2 className="vx-display text-xl font-bold text-navy-950">Te conviene Vértice ERP si…</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-600">{c.chooseUs.map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />{t}</li>)}</ul>
          </article>
        </Section>

        <section className="border-y border-slate-200 bg-white py-16">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 className="vx-display text-3xl font-bold text-navy-950">Preguntas frecuentes</h2>
            <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
              {c.faqs.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 [&::-webkit-details-marker]:hidden">
                    <h3 className="vx-display text-lg font-bold text-navy-950">{f.q}</h3>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 text-lg text-navy-950 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-slate-500 sm:text-base">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <Section className="py-16">
          <h2 className="vx-display text-xl font-bold text-navy-950">Sigue leyendo</h2>
          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {[
              ...others.map((o) => ({ href: `/comparar/${o.slug}`, label: o.linkLabel })),
              ...SOLUTION_ERP_FEATURES.slice(0, 3).map((s) => ({ href: solutionHref(s.slug), label: s.name })),
              { href: PRICING_PATH, label: 'Precios de Vértice ERP' },
            ].map((l) => (
              <li key={l.href}>
                <a href={l.href} className="group flex items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-navy-950 ring-1 ring-slate-200 transition hover:text-brand-700">
                  {l.label} <ArrowUpRight className="h-4 w-4 transition group-hover:rotate-45" />
                </a>
              </li>
            ))}
          </ul>
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
