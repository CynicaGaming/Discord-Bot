// Discord doesn't say which invite someone used. The one that has more uses than a moment ago is it.
import type { Guild } from 'discord.js';

type Known = Map<string, { uses: number; by: string | null }>;
const known = new Map<string, Known>();

export const forget = (guildId: string) => void known.delete(guildId);

async function read(guild: Guild): Promise<Known | null> {
  if (!guild.members.me?.permissions.has('ManageGuild')) return null;
  const invites = await guild.invites.fetch({ cache: false }).catch(() => null);
  return invites && new Map(invites.map((i) => [i.code, { uses: i.uses ?? 0, by: i.inviterId }]));
}

/** once: only if nothing is known yet. */
export async function remember(guild: Guild, once = false) {
  if (once && known.has(guild.id)) return;
  // Also when that didn't work, so it isn't tried again every few seconds.
  known.set(guild.id, (await read(guild)) ?? new Map());
}

/** Which invite was used since the last look, as a line for the log. */
export async function usedInvite(guild: Guild) {
  const before = known.get(guild.id);
  const now = await read(guild);
  if (!now) return null;
  known.set(guild.id, now);
  if (!before?.size && !now.size) return null;
  const used = [...now].filter(([code, { uses }]) => uses > (before?.get(code)?.uses ?? 0));
  // An invite for one person is gone once it is used.
  const gone = [...(before ?? [])].filter(([code]) => !now.has(code));
  const [found] = used.length === 1 ? used : !used.length && gone.length === 1 ? gone : [];
  if (!found) return 'Invite not known';
  const [code, { by }] = found;
  return `Invite ${code}${by ? ` by <@${by}>` : ''}`;
}
