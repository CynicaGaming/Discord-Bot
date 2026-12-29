import { DiscordAPIError } from 'discord.js';

/** What the bot prints. start.sh prints lines like these too, so change both together. */
const line = (dot: string, from: string, text: string) => `${dot} ${clean(names.get(from) ?? from).padEnd(19)} ${clean(text)}`;
/** Names of modules by id, filled in when they load. */
export const names = new Map<string, string>();

// Names of members and servers end up here. They must not start a line of their own, or change colors or direction.
const clean = (text: string) => text.replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]+/gu, ' ');

/** What went wrong and where in this bot, without the request: its address can hold a token. */
export function explain(error: unknown): string[] {
  if (!(error instanceof Error)) return String(error).split('\n').map(clean);
  const kind = error instanceof DiscordAPIError ? ` (Discord error ${error.code})` : error.name === 'Error' ? '' : ` (${error.name})`;
  const [first, ...rest] = error.message.split('\n').map(clean);
  const stack = (error.stack ?? '').split('\n').filter((l) => !l.includes('node_modules'));
  const ours = [...new Set(stack.flatMap((l) => /\b(?:src|web)\/[\w/.-]+:\d+/.exec(l) ?? []))].slice(0, 4);
  return [first + kind, ...rest, ...ours.map((place) => `at ${place}`), ...(error.cause ? explain(error.cause).map((l) => `because: ${l}`) : [])];
}

export const say = (from: string, text: string) => console.log(line('🔵', from, text));
export const done = (from: string, text: string) => console.log(line('🟢', from, text));
export const caution = (from: string, text: string) => console.warn(line('🟡', from, text));
/** `from` is the id of a module, or a part of the bot such as "Website". */
export const fail = (from: string, text: string, error?: unknown) =>
  console.error([line('🔴', from, text), ...(error === undefined ? [] : explain(error).map((l) => `      ${l}`))].join('\n'));
