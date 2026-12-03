// Guías (/guias y /guias/<slug>). Se prerenderizan como HTML estático (sin JS).
import { ArrowRight, ArrowUpRight, Clock, Download } from 'lucide-react';
import { GUIDES, guideHref, type Guide } from './guides-data';
import { ERP_DEMO_EXTERNAL, ERP_DEMO_HREF, PRICING_PATH } from './products';
import { SOLUTIONS, solutionHref } from './solution-data';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import './landing.css';

const ext = ERP_DEMO_EXTERNAL ? { target: '_blank', rel: 'noopener noreferrer' } : {};
const fmtDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });

export function GuidesIndexPage() {
  return (
    <div id="top" className="vx-root min-h-screen">
      <SiteHeader product="erp" />
      <main className="mx-auto max-w-5xl px-4 pb-20 pt-32 sm:px-6 sm:pt-40 lg:px-8">
        <nav aria-label="Ruta" className="vx-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
          <a href="/" className="hover:text-brand-600">Vértice ERP</a> <span className="mx-1.5">/</span> <span className="text-brand-600">Guías</span>
        </nav>
        <h1 className="vx-display mt-6 text-[2.4rem] font-bold leading-[1.04] text-navy-950 sm:text-6xl">Guías para pymes</h1>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-500 sm:text-lg">Inventario, facturación, cobranzas y gestión explicados con ejemplos, para dueños de negocio y contadores en Perú.</p>
        <ul className="mt-12 grid gap-4 md:grid-cols-2">
          {GUIDES.map((g) => (
            <li key={g.slug}>
              <a href={guideHref(g.slug)} className="group flex h-full flex-col rounded-3xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lg">
                <span className="vx-mono flex items-center gap-1.5 text-[11px] text-slate-400"><Clock className="h-3.5 w-3.5" />{g.readMinutes} min de lectura</span>
                <h2 className="vx-display mt-3 text-xl font-bold text-navy-950 group-hover:text-brand-700">{g.title}</h2>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-500">{g.description}</p>
                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600">Leer guía <ArrowRight className="h-4 w-4" /></span>
              </a>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}

export function GuidePage({ guide }: { guide: Guide }) {
  const g = guide;
  const solution = SOLUTIONS.find((s) => s.slug === g.solution);
  const others = GUIDES.filter((o) => o.slug !== g.slug);
  return (
    <div id="top" className="vx-root min-h-screen">
      <SiteHeader product="erp" />
      <main className="pb-20 pt-32 sm:pt-40">
        <article className="mx-auto max-w-3xl px-4 sm:px-6">
          <nav aria-label="Ruta" className="vx-mono text-[11px] uppercase tracking-[0.2em] text-slate-400">
            <a href="/" className="hover:text-brand-600">Vértice ERP</a> <span className="mx-1.5">/</span> <a href="/guias" className="hover:text-brand-600">Guías</a>
          </nav>
          <h1 className="vx-display mt-6 text-[2.2rem] font-bold leading-[1.08] text-navy-950 sm:text-5xl">{g.h1}</h1>
          <p className="vx-mono mt-5 flex flex-wrap items-center gap-x-3 text-[11px] text-slate-400">
            <span>Equipo Vértice</span><span aria-hidden="true">·</span><time dateTime={g.published}>{fmtDate(g.published)}</time><span aria-hidden="true">·</span><span>{g.readMinutes} min de lectura</span>
          </p>
          <p className="mt-6 text-lg leading-relaxed text-slate-600">{g.intro}</p>
          {g.download && (
            <div className="mt-8 flex flex-col gap-4 rounded-3xl border border-emerald-200 bg-emerald-50/60 p-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-emerald-900"><span className="block font-semibold">Plantilla gratuita</span>{g.download.note}</p>
              <a href={g.download.href} download className="inline-flex shrink-0 items-center gap-2 rounded-full bg-navy-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-600"><Download className="h-4 w-4" />{g.download.label}</a>
            </div>
          )}

          {g.sections.map((s) => (
            <section key={s.h2} className="mt-12">
              <h2 className="vx-display text-2xl font-bold text-navy-950 sm:text-3xl">{s.h2}</h2>
              {s.paras?.map((p) => <p key={p} className="mt-4 leading-relaxed text-slate-600">{p}</p>)}
              {s.list && (
                <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-slate-600 marker:text-brand-500">
                  {s.list.map((li) => <li key={li}>{li}</li>)}
                </ul>
              )}
              {s.table && (
                <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <caption className="px-4 pt-4 text-left text-xs text-slate-400">{s.table.caption}</caption>
                    <thead className="text-xs text-slate-500">
                      <tr>{s.table.head.map((h) => <th key={h} scope="col" className="border-b border-slate-200 px-4 py-3 font-semibold">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {s.table.rows.map((r) => (
                        <tr key={r[0]}>{r.map((c, i) => i === 0 ? <th key={i} scope="row" className="px-4 py-3 font-medium text-navy-950">{c}</th> : <td key={i} className="vx-mono px-4 py-3 text-navy-950">{c}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}

          <section className="mt-14">
            <h2 className="vx-display text-2xl font-bold text-navy-950">Preguntas frecuentes</h2>
            <dl className="mt-6 space-y-6">
              {g.faqs.map((f) => (
                <div key={f.q}>
                  <dt className="font-semibold text-navy-950">{f.q}</dt>
                  <dd className="mt-1.5 leading-relaxed text-slate-600">{f.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          {g.sources && g.sources.length > 0 && (
            <section className="mt-12 rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-200">
              <h2 className="text-sm font-semibold text-navy-950">Fuentes oficiales</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {g.sources.map((src) => <li key={src.href}><a href={src.href} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline underline-offset-2 hover:text-brand-600">{src.label}</a></li>)}
              </ul>
            </section>
          )}

          <aside className="relative mt-14 overflow-hidden rounded-[2rem] bg-gradient-to-br from-navy-950 via-navy-900 to-brand-700 p-8 text-white">
            <p className="vx-display text-2xl font-bold leading-tight">Hazlo automático con Vértice ERP</p>
            <p className="mt-3 text-white/75">{g.ctaText}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href={ERP_DEMO_HREF} {...ext} className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-navy-950 transition hover:bg-cyan-300">Solicitar demo <ArrowUpRight className="h-4 w-4" /></a>
              {solution && <a href={solutionHref(solution.slug)} className="inline-flex items-center rounded-full border border-white/30 px-6 py-3 text-sm font-semibold text-white hover:border-white">{solution.name}</a>}
              <a href={PRICING_PATH} className="inline-flex items-center rounded-full border border-white/30 px-6 py-3 text-sm font-semibold text-white hover:border-white">Precios</a>
            </div>
          </aside>

          {others.length > 0 && (
            <section className="mt-14">
              <h2 className="vx-display text-xl font-bold text-navy-950">Más guías</h2>
              <ul className="mt-4 space-y-2">
                {others.map((o) => (
                  <li key={o.slug}>
                    <a href={guideHref(o.slug)} className="group flex items-center justify-between rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-navy-950 ring-1 ring-slate-200 transition hover:text-brand-700">
                      {o.title} <ArrowUpRight className="h-4 w-4 transition group-hover:rotate-45" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
