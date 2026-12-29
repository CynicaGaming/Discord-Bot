// How the bot looks in one server: its name, avatar, banner and bio there. Its status can't differ, since Discord has one for each bot.
import { DiscordAPIError, RateLimitError, type Guild } from 'discord.js';
import { FormError } from './form.ts';
import { defineModule } from './module.ts';
import type { Settings, Store } from './store.ts';

/** A page of the website for each server. Like the dashboard's own settings it is always on, and only administrators see it. */
export const customize = defineModule({
  id: 'bot',
  name: 'Customize Bot',
  description: 'How the bot looks in this server.',
  look: { icon: ['M12 8V4H8', 'M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z', 'M2 14h2', 'M20 14h2', 'M15 13v2', 'M9 13v2'] },
  settings: {
    botName: { type: 'text', optional: true, label: 'Bot Name', help: "Leave anything here empty to keep the bot's usual one.", default: '', maxLength: 32 },
    botAvatar: { type: 'image', label: 'Bot Avatar', width: 512, height: 512 },
    botBanner: { type: 'image', label: 'Bot Banner', width: 1020, height: 360 },
    botBio: { type: 'text', optional: true, multiline: true, label: 'Bot Bio', default: '', maxLength: 190 },
  },
});

const NONE = { botName: '', botAvatar: null, botBanner: null, botBio: '' };

/** Tells Discord what changed. Throws a FormError when it says no, so that nothing is saved that isn't shown. */
export async function dressBot(store: Store, guild: Guild, before: Settings, after: Settings) {
  const isNew = (key: string) => before[key] !== after[key];
  const picture = (key: string) => {
    const png = store.image(guild.id, after[key] as string | null);
    return png ? Buffer.from(png) : null;
  };
  const changes = {
    ...(isNew('botName') && { nick: (after.botName as string) || null }),
    ...(isNew('botAvatar') && { avatar: picture('botAvatar') }),
    ...(isNew('botBanner') && { banner: picture('botBanner') }),
    ...(isNew('botBio') && { bio: (after.botBio as string) || null }),
  };
  if (!Object.keys(changes).length) return;
  if ('nick' in changes && !guild.members.me!.permissions.has('ChangeNickname')) throw new FormError("The bot can't change its name here. Give its role the Change Nickname permission.");
  try {
    await guild.members.editMe(changes);
  } catch (error) {
    if (error instanceof RateLimitError || (error instanceof DiscordAPIError && /RATE_LIMIT/.test(JSON.stringify(error.rawError)))) {
      throw new FormError("Discord doesn't let a bot change its look that often. Wait a few minutes, then save again.");
    }
    if (error instanceof DiscordAPIError) throw new FormError(`Discord didn't accept how the bot should look: ${reasonOf(error.rawError) ?? error.message}`);
    throw error;
  }
}

/** Discord puts what is wrong somewhere inside, next to the name of the field. */
function reasonOf(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return;
  if ('_errors' in value) return (value._errors as { message: string }[])[0]?.message;
  for (const inner of Object.values(value)) {
    const reason = reasonOf(inner);
    if (reason) return reason;
  }
}

/** Discord forgets all of it when the bot is kicked. This brings it back with the bot. */
export const redressBot = (store: Store, guild: Guild) => dressBot(store, guild, NONE, store.get(guild.id, customize).settings);

/** What the bot looks like without any of it, for the preview. */
export function usualLook(store: Store, guild: Guild) {
  const { user, application } = guild.client;
  // Somebody may have renamed it in Discord. That stays until there is a name here.
  const isNamed = !!store.get(guild.id, customize).settings.botName;
  return {
    name: isNamed ? user.displayName : guild.members.me!.displayName,
    username: user.username,
    avatar: user.displayAvatarURL({ extension: 'png', size: 256 }),
    banner: user.bannerURL({ extension: 'png', size: 600 }) ?? null,
    bio: application.description ?? '',
  };
}

/** For the client's options. Discord may want a wait of many minutes here, and whoever pressed Save shouldn't have to sit through it. */
export const isTooLong = ({ method, route, retryAfter }: { method: string; route: string; retryAfter: number }) => method === 'PATCH' && /\/members\/(@|%40)me$/.test(route) && retryAfter > 5000;
