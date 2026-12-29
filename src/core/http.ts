// What every part of the website's server uses to answer.
import type { ServerResponse } from 'node:http';

/** wait: in how many seconds it makes sense to try again. */
export class HttpError extends Error {
  status: number;
  wait?: number;
  constructor(status: number, message: string, wait?: number) {
    super(message);
    this.status = status;
    this.wait = wait;
  }
}

export const headers = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; " +
    "img-src 'self' https: data: blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}

export type Counter = { minute: number; requests: number };
export const newCounter = (): Counter => ({ minute: 0, requests: 0 });

/** Counts a request. False once there were too many in this minute. */
export function isWithin(most: number, counter: Counter) {
  const minute = Math.floor(Date.now() / 60_000);
  if (counter.minute !== minute) Object.assign(counter, { minute, requests: 0 });
  return ++counter.requests <= most;
}

/** The same, for someone who should wait until the next minute. */
export function requireWithin(most: number, counter: Counter, what: string) {
  if (!isWithin(most, counter)) throw new HttpError(429, `Too many ${what}. Wait a minute and try again.`, 60 - (Math.floor(Date.now() / 1000) % 60));
}
