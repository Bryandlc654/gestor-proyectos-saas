import { Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Message } from './PublicBriefPage';
import { publicGet, publicInput, publicPost } from './publicApi';

interface PublicSurvey {
  csrfToken: string;
  agency: string;
  project: string | null;
  name: string | null;
  question: string;
  answered: boolean;
  expired: boolean;
}

function scoreColor(score: number, selected: boolean): string {
  if (!selected) return 'border-slate-200 bg-white text-slate-600 hover:border-slate-300';
  if (score >= 9) return 'border-emerald-500 bg-emerald-500 text-white';
  if (score >= 7) return 'border-amber-400 bg-amber-400 text-white';
  return 'border-rose-500 bg-rose-500 text-white';
}

export function PublicNpsPage() {
  const { token = '' } = useParams();
  const [survey, setSurvey] = useState<PublicSurvey | null>(null);
  const [loadError, setLoadError] = useState('');
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    publicGet<PublicSurvey>({ nps: token })
      .then((data) => { setSurvey(data); document.title = `Encuesta · ${data.agency}`; })
      .catch((err: Error) => setLoadError(err.message));
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!survey || score === null) return;
    setSending(true);
    setError('');
    try {
      await publicPost(survey.csrfToken, { action: 'nps', token, score, comment });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar.');
    } finally {
      setSending(false);
    }
  };

  const followUp = score === null ? '' : score >= 9 ? '¡Genial! ¿Qué es lo que más valoras de trabajar con nosotros?' : score >= 7 ? '¿Qué podríamos hacer para que fuera un 10?' : 'Sentimos no haber estado a la altura. ¿Qué salió mal?';

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-xl">
        {loadError && <Message title="Encuesta no disponible" text={loadError} />}
        {!survey && !loadError && <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>}
        {survey && (done || survey.answered) && <Message title="¡Gracias por tu respuesta!" text={`Tu opinión ayuda a ${survey.agency} a mejorar.`} success />}
        {survey && !done && !survey.answered && survey.expired && <Message title="Encuesta caducada" text="Este enlace ya no admite respuestas." />}
        {survey && !done && !survey.answered && !survey.expired && (
          <form onSubmit={submit} className="space-y-6 rounded-3xl border border-slate-200/70 bg-white p-6 shadow-sm sm:p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">{survey.agency}</p>
              <h1 className="mt-2 text-lg font-semibold leading-snug text-slate-900">{survey.question}</h1>
              {survey.project && <p className="mt-1 text-sm text-slate-500">Proyecto: {survey.project}</p>}
            </div>
            <fieldset>
              <legend className="sr-only">Puntuación de 0 a 10</legend>
              <div className="grid grid-cols-11 gap-1 sm:gap-1.5">
                {Array.from({ length: 11 }, (_, value) => (
                  <label key={value} className={`flex h-10 cursor-pointer items-center justify-center rounded-lg border text-sm font-semibold transition sm:h-11 ${scoreColor(value, score === value)}`}>
                    <input type="radio" name="score" className="sr-only" checked={score === value} onChange={() => setScore(value)} />
                    {value}
                  </label>
                ))}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-slate-400"><span>Nada probable</span><span>Muy probable</span></div>
            </fieldset>
            {score !== null && (
              <div>
                <p className="mb-1.5 text-sm font-medium text-slate-700">{followUp} <span className="font-normal text-slate-400">(opcional)</span></p>
                <textarea rows={4} maxLength={5000} value={comment} onChange={(e) => setComment(e.target.value)} className={publicInput} />
              </div>
            )}
            {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</p>}
            <button type="submit" disabled={sending || score === null} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50 sm:w-auto">
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}Enviar respuesta
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
