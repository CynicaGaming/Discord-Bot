import type { Guild } from 'discord.js';

/** What someone picked or typed as Discord wants it, or null if this server can't use it. */
export function emojiOf(guild: Guild, typed: string): string | null {
  const custom = /^<a?:\w+:(\d+)>$/.exec(typed)?.[1];
  const name = /^:(\w+):$/.exec(typed)?.[1];
  if (custom || name) return guild.emojis.cache.find((e) => e.id === custom || e.name === name)?.toString() ?? null;
  // Copied emoji may lack the invisible mark that makes them colorful.
  return [typed, `${typed}\uFE0F`].find((e) => /^\p{RGI_Emoji}$/v.test(e)) ?? null;
}
