import { ArrowRight, Check, CheckCircle2, Clock, Loader2, Lock, MessageSquareText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import type { BriefField } from '../../types';
import { publicGet, publicInput, publicPost } from './publicApi';

interface PublicBrief {
  csrfToken: string;
  agency: { name: string; logoUrl: string | null };
  title: string;
  intro: string | null;
  fields: BriefField[];
}

type Answer = string | string[];

const CHOICE_TYPES = new Set(['select', 'multiselect']);

function isAnswered(value: Answer | undefined): boolean {
  return Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim() !== '';
}

export function PublicBriefPage() {
  const { token = '' } = useParams();
  const [form, setForm] = useState<PublicBrief | null>(null);
  const [loadError, setLoadError] = useState('');
  const [contact, setContact] = useState({ name: '', email: '', company: '', phone: '', website: '' });
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [missing, setMissing] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    publicGet<PublicBrief>({ brief: token })
      .then((data) => { setForm(data); document.title = `${data.title} · ${data.agency.name}`; })
      .catch((err: Error) => setLoadError(err.message));
  }, [token]);

  // Progreso: datos de contacto obligatorios + preguntas obligatorias respondidas.
  const progress = useMemo(() => {
    if (!form) return 0;
    const required = form.fields.filter((field) => field.required);
    const total = 2 + required.length;
    const doneCount = (contact.name.trim() ? 1 : 0) + (contact.email.trim() ? 1 : 0) + required.filter((field) => isAnswered(answers[field.id])).length;
    return Math.round((doneCount / total) * 100);
  }, [form, contact, answers]);

  const minutes = form ? Math.max(1, Math.round((form.fields.length * 30 + 40) / 60)) : 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    // Las opciones con casillas no tienen validación nativa del navegador.
    const firstMissing = form.fields.find((field) => field.required && CHOICE_TYPES.has(field.type) && !isAnswered(answers[field.id]));
    if (firstMissing) {
      setMissing(firstMissing.id);
      fieldRefs.current[firstMissing.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setSending(true);
    setError('');
    try {
      const result = await publicPost<{ message: string }>(form.csrfToken, { action: 'brief', token, ...contact, answers });
      setDone(result.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar.');
    } finally {
      setSending(false);
    }
  };

  const setAnswer = (id: string, value: Answer) => {
    setAnswers((current) => ({ ...current, [id]: value }));
    if (missing === id) setMissing(null);
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-slate-50">
      {/* Fondo decorativo */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[380px] bg-gradient-to-b from-brand-600 via-brand-600/90 to-brand-500/0" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 top-40 h-72 w-72 rounded-full bg-sky-300/20 blur-3xl" />

      {form && !done && (
        <div className="fixed inset-x-0 top-0 z-20 h-1 bg-white/30" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso del formulario">
          <div className="h-full bg-emerald-400 transition-all duration-500" style={{ width: `${progress}%` }} />
        </div>
      )}

      <div className="relative mx-auto max-w-2xl px-4 pb-16 pt-8 sm:pt-12">
        {loadError && <div className="pt-16"><Message title="Formulario no disponible" text={loadError} /></div>}
        {!form && !loadError && <div className="flex justify-center py-32"><Loader2 className="h-7 w-7 animate-spin text-white" /></div>}

        {form && (
          <>
            <header className="mb-8 flex items-center justify-center gap-3">
              {form.agency.logoUrl
                ? <span className="flex h-12 items-center rounded-2xl bg-white px-3 shadow-lg shadow-brand-900/10"><img src={form.agency.logoUrl} alt={form.agency.name} className="max-h-8 max-w-[160px] object-contain" /></span>
                : <span className="flex items-center gap-2.5"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-base font-bold text-brand-700 shadow-lg shadow-brand-900/10">{form.agency.name.slice(0, 1).toUpperCase()}</span><span className="text-sm font-semibold text-white">{form.agency.name}</span></span>}
            </header>

            {done ? (
              <Message title="¡Gracias! Recibimos tu brief" text={done} success footer={`El equipo de ${form.agency.name} lo revisará y te contactará pronto.`} />
            ) : (
              <form onSubmit={submit} className="space-y-5">
                {/* Portada */}
                <div className="overflow-hidden rounded-3xl bg-white shadow-xl shadow-slate-900/5 ring-1 ring-slate-900/5">
                  <div className="px-6 pb-6 pt-7 sm:px-9 sm:pt-9">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-brand-700"><MessageSquareText className="h-3.5 w-3.5" />Brief</span>
                    <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{form.title}</h1>
                    {form.intro && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-slate-600">{form.intro}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-slate-100 bg-slate-50/70 px-6 py-3 text-xs text-slate-500 sm:px-9">
                    <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Unos {minutes} min</span>
                    <span>{form.fields.length} {form.fields.length === 1 ? 'pregunta' : 'preguntas'}</span>
                    <span><span className="text-rose-500">*</span> obligatorio</span>
                  </div>
                </div>

                {/* Contacto */}
                <Section step={1} title="Tus datos" subtitle="Para poder responderte.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Nombre" required><input required maxLength={150} autoComplete="name" placeholder="Tu nombre" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className={inputClass} /></Field>
                    <Field label="Correo electrónico" required><input required type="email" maxLength={150} autoComplete="email" placeholder="tu@empresa.com" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className={inputClass} /></Field>
                    <Field label="Empresa"><input maxLength={150} autoComplete="organization" placeholder="Opcional" value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} className={inputClass} /></Field>
                    <Field label="Teléfono"><input maxLength={40} type="tel" autoComplete="tel" placeholder="Opcional" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className={inputClass} /></Field>
                  </div>
                  {/* Campo trampa para bots: oculto a personas y lectores de pantalla */}
                  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                    <label>Sitio web<input tabIndex={-1} autoComplete="off" value={contact.website} onChange={(e) => setContact({ ...contact, website: e.target.value })} /></label>
                  </div>
                </Section>

                {/* Preguntas */}
                {form.fields.length > 0 && (
                  <Section step={2} title="Sobre tu proyecto" subtitle="Cuanto más detalle, mejor propuesta podremos prepararte.">
                    <div className="space-y-3">
                      {form.fields.map((field, index) => {
                        const answered = isAnswered(answers[field.id]);
                        const isMissing = missing === field.id;
                        return (
                          <div
                            key={field.id}
                            ref={(element) => { fieldRefs.current[field.id] = element; }}
                            className={`rounded-2xl border p-4 transition sm:p-5 ${isMissing ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200/80 bg-slate-50/40 focus-within:border-brand-300 focus-within:bg-white focus-within:shadow-sm'}`}
                          >
                            <div className="mb-3 flex items-start gap-3">
                              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition ${answered ? 'bg-emerald-500 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200'}`}>
                                {answered ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : index + 1}
                              </span>
                              {/* Las opciones son un grupo (no un control único): se nombran con aria-labelledby. */}
                              {CHOICE_TYPES.has(field.type) ? (
                                <p id={`l-${field.id}`} className="text-[15px] font-medium leading-snug text-slate-800">
                                  {field.label}{field.required && <span className="text-rose-500"> *</span>}
                                  {field.type === 'multiselect' && <span className="mt-0.5 block text-xs font-normal text-slate-400">Puedes elegir varias opciones</span>}
                                </p>
                              ) : (
                                <label htmlFor={`f-${field.id}`} className="text-[15px] font-medium leading-snug text-slate-800">
                                  {field.label}{field.required && <span className="text-rose-500"> *</span>}
                                </label>
                              )}
                            </div>
                            <div className="sm:pl-9">
                              <FieldInput field={field} value={answers[field.id]} onChange={(value) => setAnswer(field.id, value)} />
                              {isMissing && <p className="mt-2 text-xs font-medium text-rose-600" role="alert">Elige al menos una opción.</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Section>
                )}

                {/* Envío */}
                <div className="rounded-3xl bg-white p-6 shadow-xl shadow-slate-900/5 ring-1 ring-slate-900/5 sm:p-7">
                  {error && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
                  <div className="flex flex-col-reverse items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-400 sm:max-w-xs"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />Tus datos se usan solo para responder a esta solicitud.</p>
                    <button type="submit" disabled={sending} className="group inline-flex items-center justify-center gap-2 rounded-2xl bg-brand-600 px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-700 hover:shadow-brand-600/35 disabled:opacity-60">
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      {sending ? 'Enviando…' : 'Enviar brief'}
                      {!sending && <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />}
                    </button>
                  </div>
                </div>
              </form>
            )}
            <p className="mt-8 text-center text-[11px] text-slate-400">Formulario seguro de {form.agency.name}</p>
          </>
        )}
      </div>
    </div>
  );
}

const inputClass = `${publicInput} bg-white`;

function Section({ step, title, subtitle, children }: { step: number; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-white p-6 shadow-xl shadow-slate-900/5 ring-1 ring-slate-900/5 sm:p-8">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white">{step}</span>
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function FieldInput({ field, value, onChange }: { field: BriefField; value: Answer | undefined; onChange: (value: Answer) => void }) {
  const text = typeof value === 'string' ? value : '';
  const id = `f-${field.id}`;
  switch (field.type) {
    case 'textarea':
      return <textarea id={id} required={field.required} rows={4} maxLength={10000} placeholder="Escribe tu respuesta…" value={text} onChange={(e) => onChange(e.target.value)} className={`${inputClass} resize-y leading-relaxed`} />;
    case 'select':
    case 'multiselect': {
      const multi = field.type === 'multiselect';
      const list = multi ? (Array.isArray(value) ? value : []) : (text ? [text] : []);
      return (
        <div id={id} role={multi ? 'group' : 'radiogroup'} aria-labelledby={`l-${field.id}`} className="grid gap-2 sm:grid-cols-2">
          {field.options.map((option) => {
            const checked = list.includes(option);
            const toggle = () => {
              if (multi) onChange(checked ? list.filter((item) => item !== option) : [...list, option]);
              else onChange(checked && !field.required ? '' : option);
            };
            return (
              <label key={option} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/30 ${checked ? 'border-brand-500 bg-brand-50 font-medium text-brand-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}>
                <input type={multi ? 'checkbox' : 'radio'} name={id} className="sr-only" checked={checked} onChange={toggle} />
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center border transition ${multi ? 'rounded' : 'rounded-full'} ${checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`}>
                  {checked && (multi ? <Check className="h-3 w-3" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-white" />)}
                </span>
                {option}
              </label>
            );
          })}
        </div>
      );
    }
    case 'number':
      return <input id={id} type="number" step="any" required={field.required} placeholder="0" value={text} onChange={(e) => onChange(e.target.value)} className={`${inputClass} sm:max-w-xs`} />;
    case 'date':
      return <input id={id} type="date" required={field.required} value={text} onChange={(e) => onChange(e.target.value)} className={`${inputClass} sm:max-w-xs`} />;
    case 'url':
      return <input id={id} type="text" inputMode="url" placeholder="https://" required={field.required} maxLength={1000} value={text} onChange={(e) => onChange(e.target.value)} className={inputClass} />;
    default:
      return <input id={id} required={field.required} maxLength={1000} placeholder="Tu respuesta" value={text} onChange={(e) => onChange(e.target.value)} className={inputClass} />;
  }
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}{required && <span className="text-rose-500"> *</span>}</span>
      {children}
    </label>
  );
}

export function Message({ title, text, success, footer }: { title: string; text: string; success?: boolean; footer?: string }) {
  return (
    <div className="rounded-3xl bg-white px-6 py-12 text-center shadow-xl shadow-slate-900/5 ring-1 ring-slate-900/5 sm:px-10">
      {success && (
        <span className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 ring-8 ring-emerald-50/50">
          <CheckCircle2 className="h-9 w-9 text-emerald-500" />
        </span>
      )}
      <h1 className="text-xl font-bold tracking-tight text-slate-900">{title}</h1>
      <p className="mx-auto mt-2 max-w-md whitespace-pre-line text-sm leading-relaxed text-slate-500">{text}</p>
      {footer && <p className="mx-auto mt-6 max-w-md border-t border-slate-100 pt-5 text-xs text-slate-400">{footer}</p>}
    </div>
  );
}
