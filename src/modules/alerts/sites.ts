// What the websites have in common, and how the bot asks them something.
import { fail } from '../../core/output.ts';

/** Something that alerts are about. */
export interface Post {
  id: string;
  kind: 'stream' | 'video' | 'short' | 'post';
  /** Still going on. Only streams can be. */
  live: boolean;
  /** When it started or came out. */
  at: number;
  name: string;
  title: string;
  /** What a post says. */
  text?: string;
  category: string;
  link: string;
  preview: string;
  avatar: string;
}

export interface Site {
  /** Also the key of its alerts in the settings. */
  id: 'twitch' | 'kick' | 'youtube' | 'bluesky' | 'rss';
  /** Also the name of its tab. */
  name: string;
  /** The variables that hold the bot's keys for it. */
  keys: string[];
  /** What to tell someone whose text isn't an account, or isn't there, if the usual doesn't fit. */
  invalid?: string;
  unfound?: string;
  /** What the website calls an account, from its name or a link to it. Null for anything else. */
  read(text: string): string | null;
  /** Which of these accounts exist. */
  find(accounts: string[]): Promise<Set<string>>;
  /** Who is live right now, and what came out lately, by account. */
  look(accounts: string[]): Promise<Map<string, Post[]>>;
  /** How long to wait between two looks at so many accounts. */
  pace(accounts: number): number;
}

/** A website didn't accept what it was asked. */
export class Refused extends Error {
  status = 0;
}

export async function ask(url: string, headers: Record<string, string>): Promise<any> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (response.ok) return response.json();
  const text = (await response.text()).replace(/\s+/g, ' ').slice(0, 300);
  throw Object.assign(new Refused(`${new URL(url).hostname} answered ${response.status}: ${text}`), { status: response.status });
}

/** Asks as the bot's own app on a website, and logs in when that is needed. */
export function appOn(login: string, idKey: string, secretKey: string) {
  let token = '';
  async function logIn(): Promise<string> {
    const body = new URLSearchParams({ client_id: process.env[idKey]!, client_secret: process.env[secretKey]!, grant_type: 'client_credentials' });
    const response = await fetch(login, { method: 'POST', body, signal: AbortSignal.timeout(15_000) });
    // Not Refused, which would put the blame on an account.
    if (!response.ok) throw new Error(`Logging in at ${new URL(login).hostname} failed with ${response.status}. Check ${idKey} and ${secretKey}.`);
    return ((await response.json()) as any).access_token;
  }
  return async (url: string) => {
    const go = async () => ask(url, { Authorization: `Bearer ${(token ||= await logIn())}`, 'Client-Id': process.env[idKey]! });
    return go().catch((error) => {
      if (error.status !== 401) throw error;
      token = '';
      return go();
    });
  };
}

const leftOut = new Set<string>();

/** Asks about many at once, up to `size` at a time. One that the website won't accept is left out, so that the others don't suffer. */
export async function inBatches(all: string[], size: number, question: (some: string[]) => Promise<any[]>): Promise<any[]> {
  const answers: any[] = [];
  for (let i = 0; i < all.length; i += size) {
    const some = all.slice(i, i + size);
    try {
      answers.push(...(await question(some)));
    } catch (error) {
      if (!(error instanceof Refused) || ![400, 404].includes(error.status)) throw error;
      if (some.length > 1) answers.push(...(await inBatches(some, Math.ceil(some.length / 2), question)));
      else if (!leftOut.has(some[0])) {
        leftOut.add(some[0]);
        fail('alerts', `No alerts for ${some[0]}`, error);
      }
    }
  }
  return answers;
}

/** Asks about each one by itself, a few at a time. */
export async function inParallel<T, R>(all: T[], work: (one: T) => Promise<R>, size = 5): Promise<R[]> {
  const answers: R[] = [];
  for (let i = 0; i < all.length; i += size) answers.push(...(await Promise.all(all.slice(i, i + size).map(work))));
  return answers;
}

/** The part of a link after the website's address. A name by itself stays as it is. */
export function pathOf(text: string, host: string) {
  const path = text.trim().replace(/^https?:\/\//i, '').replace(new RegExp(`^([\\w-]+\\.)?${host.replaceAll('.', '\\.')}/`, 'i'), '').replace(/[?#].*$/s, '');
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** ["a", "b"] as "?key=a&key=b". */
export const many = (key: string, values: string[]) => `?${new URLSearchParams(values.map((value) => [key, value]))}`;
