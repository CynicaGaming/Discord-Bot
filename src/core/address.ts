// Where people reach the website.

/** Without a trailing slash. Browsers write addresses in small letters, and compare them exactly. */
export const publicUrl = () => process.env.PUBLIC_URL?.trim().replace(/\/+$/, '').toLowerCase();

/** HTTPS anywhere, or plain HTTP on an address the internet can't reach. No path in either. */
export const isAllowedUrl = (url: string) =>
  /^https:\/\/[^/?#@]+$/.test(url) ||
  /^http:\/\/(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})(:\d+)?$/.test(url);

/** A link to a page of the website, or null while there is no website. */
export function linkTo(page: string) {
  const url = publicUrl();
  return url && isAllowedUrl(url) && process.env.DISCORD_CLIENT_SECRET ? `${url}/#${page}` : null;
}
