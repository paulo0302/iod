const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
const full = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });

/** "há 5 minutos", "ontem", or a date for anything older than a week. */
export function relativeTime(at: number, now = Date.now()) {
  const s = Math.round((at - now) / 1000);
  const a = Math.abs(s);
  if (a < 45) return 'agora mesmo';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 7 * 86400) return rtf.format(Math.round(s / 86400), 'day');
  return full.format(at);
}
export const fullTime = (at: number) => full.format(at);
