import { ArrowRight, Check, CheckCircle2, Clock, Loader2, Lock, MessageSquareText } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { CleanInput, Pill, cleanButtonClass } from '../../components/clean';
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
      {form && !done && (
        <div className="fixed inset-x-0 top-0 z-20 h-1 bg-slate-200" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso del formulario">
          <div className="h-full bg-brand-600 transition-all duration-500" style={{ width: `${progress}%` }} />
        </div>
      )}

      <div className="relative mx-auto max-w-2xl px-4 pb-16 pt-8 sm:pt-12">
        {loadError && <div className="pt-16"><Message title="Formulario no disponible" text={loadError} /></div>}
        {!form && !loadError && <div className="flex justify-center py-32"><Loader2 className="h-7 w-7 animate-spin text-slate-400" /></div>}

        {form && (
          <>
            <header className="mb-6 flex items-center justify-center gap-3">
              {form.agency.logoUrl
                ? <span className="flex h-12 items-center rounded-2xl border border-slate-200/70 bg-white px-3 shadow-2xs"><img src={form.agency.logoUrl} alt={form.agency.name} className="max-h-8 max-w-[160px] object-contain" /></span>
                : <span className="flex items-center gap-2.5"><span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/70 bg-white text-base font-semibold text-slate-900 shadow-2xs">{form.agency.name.slice(0, 1).toUpperCase()}</span><span className="text-sm font-semibold text-slate-900">{form.agency.name}</span></span>}
            </header>

            {done ? (
              <Message title="¡Gracias! Recibimos tu brief" text={done} success footer={`El equipo de ${form.agency.name} lo revisará y te contactará pronto.`} />
            ) : (
              <form onSubmit={submit} className="space-y-5">
                {/* Portada */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-2xs">
                  <div className="px-5 pb-5 pt-6 sm:px-7 sm:pt-7">
                    <Pill tone="brand"><MessageSquareText className="h-3.5 w-3.5" />Brief</Pill>
                    <h1 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">{form.title}</h1>
                    {form.intro && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">{form.intro}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-slate-100 px-5 py-3 text-xs text-slate-500 sm:px-7">
                    <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />Unos {minutes} min</span>
                    <span>{form.fields.length} {form.fields.length === 1 ? 'pregunta' : 'preguntas'}</span>
                    <span><span className="text-rose-500">*</span> obligatorio</span>
                  </div>
                </div>

                {/* Contacto */}
                <Section step={1} title="Tus datos" subtitle="Para poder responderte.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Nombre" required><CleanInput required maxLength={150} autoComplete="name" placeholder="Tu nombre" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} /></Field>
                    <Field label="Correo electrónico" required><CleanInput required type="email" maxLength={150} autoComplete="email" placeholder="tu@empresa.com" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} /></Field>
                    <Field label="Empresa"><CleanInput maxLength={150} autoComplete="organization" placeholder="Opcional" value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} /></Field>
                    <Field label="Teléfono"><CleanInput maxLength={40} type="tel" autoComplete="tel" placeholder="Opcional" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></Field>
                  </div>
                  {/* Campo trampa para bots: oculto a personas y lectores de pantalla */}
                  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                    <label>Sitio web<input tabIndex={-1} autoComplete="off" value={contact.website} onChange={(e) => setContact({ ...contact, website: e.target.value })} /></label>
                  </div>
                </Section>

                {/* Preguntas */}
                {form.fields.length > 0 && (
                  <Section step={2} title="Sobre tu proyecto" subtitle="Cuanto más detalle, mejor propuesta podremos prepararte.">
                    <div className="divide-y divide-slate-100">
                      {form.fields.map((field, index) => {
                        const answered = isAnswered(answers[field.id]);
                        const isMissing = missing === field.id;
                        return (
                          <div
                            key={field.id}
                            ref={(element) => { fieldRefs.current[field.id] = element; }}
                            className={`py-4 first:pt-0 last:pb-0 ${isMissing ? '-mx-3 rounded-xl bg-rose-50/60 px-3' : ''}`}
                          >
                            <div className="mb-2.5 flex items-start gap-2.5">
                              <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition ${answered ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                {answered ? <Check className="h-3 w-3" strokeWidth={3} /> : index + 1}
                              </span>
                              {/* Las opciones son un grupo (no un control único): se nombran con aria-labelledby. */}
                              {CHOICE_TYPES.has(field.type) ? (
                                <p id={`l-${field.id}`} className="text-sm font-medium leading-snug text-slate-900">
                                  {field.label}{field.required && <span className="text-rose-500"> *</span>}
                                  {field.type === 'multiselect' && <span className="mt-0.5 block text-xs font-normal text-slate-500">Puedes elegir varias opciones</span>}
                                </p>
                              ) : (
                                <label htmlFor={`f-${field.id}`} className="text-sm font-medium leading-snug text-slate-900">
                                  {field.label}{field.required && <span className="text-rose-500"> *</span>}
                                </label>
                              )}
                            </div>
                            <div className="sm:pl-7">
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
                <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-2xs sm:p-6">
                  {error && <p className="mb-4 rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700" role="alert">{error}</p>}
                  <div className="flex flex-col-reverse items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500 sm:max-w-xs"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />Tus datos se usan solo para responder a esta solicitud.</p>
                    <button type="submit" disabled={sending} className={`${cleanButtonClass('primary', 'md')} w-full sm:w-auto`}>
                      <span>{sending ? 'Enviando…' : 'Enviar brief'}</span>
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </form>
            )}
            <p className="mt-8 text-center text-xs text-slate-500">Formulario seguro de {form.agency.name}</p>
          </>
        )}
      </div>
    </div>
  );
}

const textareaClass = `${publicInput} resize-y leading-relaxed`;

function Section({ step, title, subtitle, children }: { step: number; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-2xs sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-700">{step}</span>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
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
      return <textarea id={id} required={field.required} rows={4} maxLength={10000} placeholder="Escribe tu respuesta…" value={text} onChange={(e) => onChange(e.target.value)} className={textareaClass} />;
    case 'select':
    case 'multiselect': {
      const multi = field.type === 'multiselect';
      const list = multi ? (Array.isArray(value) ? value : []) : (text ? [text] : []);
      return (
        <div id={id} role={multi ? 'group' : 'radiogroup'} aria-labelledby={`l-${field.id}`} className="grid gap-1.5 sm:grid-cols-2">
          {field.options.map((option) => {
            const checked = list.includes(option);
            const toggle = () => {
              if (multi) onChange(checked ? list.filter((item) => item !== option) : [...list, option]);
              else onChange(checked && !field.required ? '' : option);
            };
            return (
              <label key={option} className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/25 ${checked ? 'bg-brand-50/70 font-medium text-brand-800' : 'text-slate-600 hover:bg-slate-50'}`}>
                <input type={multi ? 'checkbox' : 'radio'} name={id} className="sr-only" checked={checked} onChange={toggle} />
                <span className="min-w-0 flex-1">{option}</span>
                <Check className={`h-4 w-4 shrink-0 text-brand-700 transition ${checked ? 'opacity-100' : 'opacity-0'}`} strokeWidth={2.5} />
              </label>
            );
          })}
        </div>
      );
    }
    case 'number':
      return <CleanInput id={id} type="number" step="any" required={field.required} placeholder="0" value={text} onChange={(e) => onChange(e.target.value)} className="sm:max-w-xs" />;
    case 'date':
      return <CleanInput id={id} type="date" required={field.required} value={text} onChange={(e) => onChange(e.target.value)} className="sm:max-w-xs" />;
    case 'url':
      return <CleanInput id={id} type="text" inputMode="url" placeholder="https://" required={field.required} maxLength={1000} value={text} onChange={(e) => onChange(e.target.value)} />;
    default:
      return <CleanInput id={id} required={field.required} maxLength={1000} placeholder="Tu respuesta" value={text} onChange={(e) => onChange(e.target.value)} />;
  }
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-slate-700">{label}{required && <span className="text-rose-500"> *</span>}</span>
      {children}
    </label>
  );
}

export function Message({ title, text, success, footer }: { title: string; text: string; success?: boolean; footer?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/70 bg-white px-6 py-10 text-center shadow-2xs sm:px-8">
      {success && (
        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
          <CheckCircle2 className="h-6 w-6 text-emerald-600" />
        </span>
      )}
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mx-auto mt-2 max-w-md whitespace-pre-line text-sm leading-relaxed text-slate-500">{text}</p>
      {footer && <p className="mx-auto mt-5 max-w-md border-t border-slate-100 pt-4 text-xs text-slate-500">{footer}</p>}
    </div>
  );
}
