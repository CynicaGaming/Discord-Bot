import type { Guild, Message } from 'discord.js';

/** What someone picked or typed as Discord wants it, or null if this server can't use it. */
export function emojiOf(guild: Guild, typed: string): string | null {
  const custom = /^<a?:\w+:(\d+)>$/.exec(typed)?.[1];
  const name = /^:(\w+):$/.exec(typed)?.[1];
  if (custom || name) return guild.emojis.cache.find((e) => e.id === custom || e.name === name)?.toString() ?? null;
  // Copied emoji may lack the invisible mark that makes them colorful.
  return [typed, `${typed}\uFE0F`].find((e) => /^\p{RGI_Emoji}$/v.test(e)) ?? null;
}

/** An emoji however it is written, so a reaction can be matched to its choice. */
export const emojiKey = (emoji: string) => /:(\d+)>$/.exec(emoji)?.[1] ?? emoji.replaceAll('\uFE0F', '');

/** Adds the bot's own reactions, for members to click, and takes back those that are no longer a choice. */
export async function react(message: Message, wanted: string[], reset = false) {
  const keys = new Set(wanted.map(emojiKey));
  const ofChoices = [...message.reactions.cache.values()].filter(({ emoji }) => keys.has(emoji.id ?? emojiKey(emoji.name ?? '')));
  // Members reacted before Reset Reactions was on. All of them go, so the bot's own go back in the right order.
  if (reset && ofChoices.some((r) => r.count > (r.me ? 1 : 0))) {
    for (const reaction of ofChoices) {
      await reaction.remove();
      message.reactions.cache.delete(reaction.emoji.id ?? reaction.emoji.name!);
    }
  }
  const mine = new Set<string>();
  for (const reaction of message.reactions.cache.values()) {
    if (!reaction.me) continue;
    const key = reaction.emoji.id ?? emojiKey(reaction.emoji.name ?? '');
    if (keys.has(key)) mine.add(key);
    else await reaction.users.remove(message.client.user.id);
  }
  // One at a time, so they stay in order.
  for (const emoji of wanted) if (!mine.has(emojiKey(emoji))) await message.react(emoji);
}
