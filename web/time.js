// How long ago something was, in the visitor's own language.
const ago = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });
export function since(at) {
  const minutes = Math.min(0, Math.round((at - Date.now()) / 60_000));
  if (minutes > -60) return ago.format(minutes, 'minute');
  return minutes > -48 * 60 ? ago.format(Math.round(minutes / 60), 'hour') : ago.format(Math.round(minutes / 1440), 'day');
}
