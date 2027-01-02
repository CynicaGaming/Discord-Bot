// How long ago something was, or how long until it is, in the visitor's own language.
const words = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
export function relative(at) {
  const minutes = Math.round((at - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return words.format(minutes, 'minute');
  return Math.abs(minutes) < 48 * 60 ? words.format(Math.round(minutes / 60), 'hour') : words.format(Math.round(minutes / 1440), 'day');
}
/** For what has happened: a visitor's clock that runs behind doesn't put it in the future. */
export const since = (at) => relative(Math.min(at, Date.now()));
