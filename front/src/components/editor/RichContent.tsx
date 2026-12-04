import { useQuery } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiGet } from '../../lib/api';
import { mentionPath } from './mentions';

/**
 * Muestra HTML ya saneado en el servidor (App\Support\HtmlSanitizer o Markdown escapado).
 * Las menciones navegan dentro de la app sin recargar la página.
 */
export function RichContent({ html, className = '' }: { html: string; className?: string }) {
  const navigate = useNavigate();
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const mention = target.closest<HTMLElement>('span[data-type="mention"]');
    if (mention) {
      const path = mentionPath(mention.dataset.id ?? '');
      if (path) { event.preventDefault(); navigate(path); }
      return;
    }
    const anchor = target.closest<HTMLAnchorElement>('a[href^="/app/"]');
    if (anchor && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      navigate(anchor.getAttribute('href')!.replace(/^\/app/, ''));
    }
  };
  // eslint-disable-next-line react/no-danger -- contenido saneado en el servidor
  return <div className={`rich-content rich-view md-content ${className}`} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

export interface Backlink { type: 'wiki' | 'doc'; id: number; title: string; url: string; context: string; updatedAt: string }

/** "Mencionado en": documentos y páginas que citan este elemento. */
export function Backlinks({ target, items: provided, title = 'Mencionado en' }: { target?: string; items?: Backlink[]; title?: string }) {
  const query = useQuery({
    queryKey: ['backlinks', target],
    queryFn: () => apiGet<{ items: Backlink[] }>('mentions.php', { target }),
    enabled: Boolean(target) && !provided,
  });
  const items = provided ?? query.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <div className="mt-8 border-t border-slate-100 pt-4">
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400"><Link2 className="h-3.5 w-3.5" />{title} ({items.length})</p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {items.map((item) => (
          <li key={`${item.type}-${item.id}`}>
            <Link to={item.url} className="block rounded-xl border border-slate-200 px-3 py-2 hover:border-brand-300">
              <span className="block truncate text-xs font-medium text-slate-800">{item.title}</span>
              <span className="block truncate text-[10px] text-slate-400">{item.context}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
