// Discord doesn't say which invite someone used. The one that has more uses than a moment ago is it.
// Roles depend on it, so whatever can't be told apart is unknown, never a guess.
import { AuditLogEvent, type Guild, type GuildAuditLogsEntry, type GuildMember } from 'discord.js';
import { MINUTE } from './time.ts';
import { inTurn } from './turns.ts';

type Known = Map<string, { uses: number; by: string | null; maxUses?: number | null; until?: number | null }>;
/** code: null when it can't be told. */
export type Used = { code: string | null; by: string | null };

const known = new Map<string, Known>();
/** Which modules want to know, for each server. */
const wanted = new Map<string, Set<string>>();
const tried = new Map<string, number>();
const UNKNOWN: Used = { code: null, by: null };

const turn = <T>(guild: Guild, work: () => Promise<T>) => inTurn(`invites ${guild.id}`, work);

/** Every invite with its uses, the server's custom link too. null if Discord doesn't say. */
async function read(guild: Guild): Promise<Known | null> {
  if (!guild.members.me?.permissions.has('ManageGuild')) return null;
  try {
    const invites = await guild.invites.fetch({ cache: false });
    const now: Known = new Map(invites.map((i) => [i.code, { uses: i.uses ?? 0, by: i.inviterId, maxUses: i.maxUses, until: i.expiresTimestamp }]));
    if (guild.vanityURLCode) {
      const { code, uses } = await guild.fetchVanityData();
      if (code) now.set(code, { uses, by: null });
    }
    return now;
  } catch {
    return null;
  }
}

/** Starts or stops counting for a module. Fine to call often: it asks Discord once, and again later if that didn't work. */
export function track(guild: Guild, module: string, isOn: boolean, isSave = false) {
  const who = wanted.get(guild.id) ?? new Set();
  wanted.set(guild.id, who);
  who[isOn ? 'add' : 'delete'](module);
  if (!who.size) return void (known.delete(guild.id), tried.delete(guild.id), wanted.delete(guild.id));
  if (known.has(guild.id) || (!isSave && Date.now() - (tried.get(guild.id) ?? 0) < 5 * MINUTE)) return;
  tried.set(guild.id, Date.now());
  return turn(guild, async () => {
    const now = await read(guild);
    if (now && wanted.has(guild.id)) known.set(guild.id, now);
  });
}

/** Whether the server has this invite, as far as known. */
export const hasInvite = (guild: Guild, code: string) => known.get(guild.id)?.has(code) ?? true;

/** For the audit log. A new invite may be gone after its first use, and one that someone deleted wasn't used up. */
export async function inviteChanged({ action, changes }: Pick<GuildAuditLogsEntry, 'action' | 'changes'>, guild: Guild) {
  if (!known.has(guild.id) || (action !== AuditLogEvent.InviteCreate && action !== AuditLogEvent.InviteDelete)) return;
  await turn(guild, async () => {
    const before = known.get(guild.id);
    if (action === AuditLogEvent.InviteDelete) return void before?.delete(String(changes.find((c) => c.key === 'code')?.old));
    for (const [code, invite] of (await read(guild)) ?? []) if (!before?.has(code)) before?.set(code, { ...invite, uses: 0 });
  });
}

/** One answer for each time someone joins, however many modules ask. */
const answers = new WeakMap<GuildMember, Promise<Used | null>>();

/** Which invite a member just used. null: the server has none, or the bot may not see them. */
export function usedInvite(member: GuildMember): Promise<Used | null> {
  const { guild } = member;
  // Bots are added without one.
  if (member.user.bot) return Promise.resolve(null);
  const answer = answers.get(member) ?? turn(guild, () => compare(guild));
  answers.set(member, answer);
  return answer;
}

async function compare(guild: Guild): Promise<Used | null> {
  const before = known.get(guild.id);
  const now = await read(guild);
  if (!now) return null;
  known.set(guild.id, now);
  if (!before) return UNKNOWN;
  if (!before.size && !now.size) return null;
  const used = [...now].filter(([code, { uses }]) => uses > (before.get(code)?.uses ?? 0));
  if (used.length === 1) {
    const [code, invite] = used[0];
    // It wasn't there before, such as a custom link that was just turned on. Only a first use is certain.
    if (!before.has(code) && invite.uses !== 1) return UNKNOWN;
    const uses = (before.get(code)?.uses ?? 0) + 1;
    // Others came with the same one at the same moment. Their turn is next.
    now.set(code, { ...invite, uses });
    return { code, by: invite.by };
  }
  if (used.length) return UNKNOWN;
  // An invite is gone after its last use. One that ran out of time is gone too, but nobody used it.
  const gone = [...before].filter(([code, { uses, maxUses, until }]) => !now.has(code) && maxUses && uses + 1 >= maxUses && !(until && until <= Date.now()));
  return gone.length === 1 ? { code: gone[0][0], by: gone[0][1].by } : UNKNOWN;
}

/** As a line for the log. */
export const inviteLine = (used: Used | null) => used && (used.code ? `Invite ${used.code}${used.by ? ` by <@${used.by}>` : ''}` : 'Invite unknown');
