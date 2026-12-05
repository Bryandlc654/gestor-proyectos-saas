/** El editor devuelve HTML: está vacío si no tiene texto ni menciones. */
export function isEmptyHtml(html: string): boolean {
  return html.replace(/<(?!span[^>]*data-type="mention")[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() === '';
}
