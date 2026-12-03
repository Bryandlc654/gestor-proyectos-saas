import { CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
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

export function PublicBriefPage() {
  const { token = '' } = useParams();
  const [form, setForm] = useState<PublicBrief | null>(null);
  const [loadError, setLoadError] = useState('');
  const [contact, setContact] = useState({ name: '', email: '', company: '', phone: '', website: '' });
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    publicGet<PublicBrief>({ brief: token })
      .then((data) => { setForm(data); document.title = `${data.title} · ${data.agency.name}`; })
      .catch((err: Error) => setLoadError(err.message));
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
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

  const setAnswer = (id: string, value: Answer) => setAnswers((current) => ({ ...current, [id]: value }));

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        {loadError && <Message title="Formulario no disponible" text={loadError} />}
        {!form && !loadError && <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>}
        {form && (
          <>
            <header className="mb-6 flex items-center gap-3">
              {form.agency.logoUrl ? <img src={form.agency.logoUrl} alt="" className="h-10 w-10 rounded-xl object-contain" /> : <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white">{form.agency.name.slice(0, 1)}</div>}
              <p className="text-sm font-semibold text-slate-700">{form.agency.name}</p>
            </header>
            {done ? (
              <Message title="¡Enviado!" text={done} success />
            ) : (
              <form onSubmit={submit} className="space-y-6 rounded-3xl border border-slate-200/70 bg-white p-6 shadow-sm sm:p-8">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-slate-900">{form.title}</h1>
                  {form.intro && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-500">{form.intro}</p>}
                </div>

                <section className="grid gap-4 sm:grid-cols-2">
                  <Field label="Nombre" required><input required maxLength={150} autoComplete="name" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className={publicInput} /></Field>
                  <Field label="Correo electrónico" required><input required type="email" maxLength={150} autoComplete="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className={publicInput} /></Field>
                  <Field label="Empresa"><input maxLength={150} autoComplete="organization" value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} className={publicInput} /></Field>
                  <Field label="Teléfono"><input maxLength={40} type="tel" autoComplete="tel" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className={publicInput} /></Field>
                </section>
                {/* Campo trampa para bots: oculto a personas y lectores de pantalla */}
                <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                  <label>Sitio web<input tabIndex={-1} autoComplete="off" value={contact.website} onChange={(e) => setContact({ ...contact, website: e.target.value })} /></label>
                </div>

                <section className="space-y-5 border-t border-slate-100 pt-6">
                  {form.fields.map((field) => (
                    <Field key={field.id} label={field.label} required={field.required}>
                      <FieldInput field={field} value={answers[field.id]} onChange={(value) => setAnswer(field.id, value)} />
                    </Field>
                  ))}
                </section>

                {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
                <button type="submit" disabled={sending} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-brand-500/25 hover:bg-brand-700 disabled:opacity-60 sm:w-auto">
                  {sending && <Loader2 className="h-4 w-4 animate-spin" />}Enviar
                </button>
                <p className="text-[11px] text-slate-400">Usaremos tus datos solo para responder a esta solicitud.</p>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FieldInput({ field, value, onChange }: { field: BriefField; value: Answer | undefined; onChange: (value: Answer) => void }) {
  const text = typeof value === 'string' ? value : '';
  switch (field.type) {
    case 'textarea':
      return <textarea required={field.required} rows={4} maxLength={10000} value={text} onChange={(e) => onChange(e.target.value)} className={publicInput} />;
    case 'select':
      return (
        <select required={field.required} value={text} onChange={(e) => onChange(e.target.value)} className={publicInput}>
          <option value="">Elige una opción</option>
          {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    case 'multiselect': {
      const list = Array.isArray(value) ? value : [];
      return (
        <div className="flex flex-wrap gap-2">
          {field.options.map((option) => {
            const checked = list.includes(option);
            return (
              <label key={option} className={`cursor-pointer rounded-xl border px-3 py-2 text-sm transition ${checked ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                <input type="checkbox" className="sr-only" checked={checked} onChange={() => onChange(checked ? list.filter((item) => item !== option) : [...list, option])} />
                {option}
              </label>
            );
          })}
        </div>
      );
    }
    case 'number':
      return <input type="number" step="any" required={field.required} value={text} onChange={(e) => onChange(e.target.value)} className={publicInput} />;
    case 'date':
      return <input type="date" required={field.required} value={text} onChange={(e) => onChange(e.target.value)} className={publicInput} />;
    case 'url':
      return <input type="text" inputMode="url" placeholder="https://" required={field.required} maxLength={1000} value={text} onChange={(e) => onChange(e.target.value)} className={publicInput} />;
    default:
      return <input required={field.required} maxLength={1000} value={text} onChange={(e) => onChange(e.target.value)} className={publicInput} />;
  }
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">{label}{required && <span className="text-rose-500"> *</span>}</p>
      {children}
    </div>
  );
}

export function Message({ title, text, success }: { title: string; text: string; success?: boolean }) {
  return (
    <div className="rounded-3xl border border-slate-200/70 bg-white p-10 text-center shadow-sm">
      {success && <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-500" />}
      <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
      <p className="mx-auto mt-2 max-w-md whitespace-pre-line text-sm text-slate-500">{text}</p>
    </div>
  );
}
