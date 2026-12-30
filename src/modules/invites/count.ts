import type { Guild, GuildMember } from 'discord.js';
import { usedInvite } from '../../core/invites.ts';
import { log, logFailure } from '../../core/log.ts';
import type { Context } from '../../core/module.ts';
import { nameOf, namesOf } from '../../core/people.ts';
import { givable } from '../../core/roles.ts';
import { DAY } from '../../core/time.ts';
import { invites, type Score } from './data.ts';
import type { settings } from './settings.ts';

export type Desk = Context<typeof settings>;

/** One entry for each time someone joins, whoever asks first: the module itself, or a welcome message that names the inviter. */
const joining = new WeakMap<GuildMember, Promise<string | null>>();

/** Writes down who invited a new member. Returns the inviter. */
export function record({ store }: Desk, member: GuildMember) {
  const known = joining.get(member);
  if (known) return known;
  const job = (async () => {
    const { guild, user } = member;
    const used = (await usedInvite(member)) ?? { code: null, by: null };
    // Invites by bots have no person behind them, except those someone made on the website.
    const maker = invites(store).makerOf(guild.id, used.code);
    const by = maker ?? (used.by && !(await guild.client.users.fetch(used.by).catch(() => null))?.bot ? used.by : null);
    invites(store).join(guild.id, user.id, { code: used.code, by }, user.createdTimestamp);
    return by === user.id ? null : by;
  })();
  joining.set(member, job);
  return job;
}

/** For the welcome message. New ones count here before their time is up, or the number would never include whoever just joined. */
export async function joined(desk: Desk, member: GuildMember) {
  const id = await record(desk, member);
  if (!id) return {} as Record<string, string>;
  const { counted, waiting } = invites(desk.store).scores(member.guild.id, desk.settings).find((s) => s.id === id) ?? { counted: 0, waiting: 0 };
  const name = member.guild.members.cache.get(id)?.displayName ?? nameOf(await namesOf({ guild: member.guild, store: desk.store }, [id]), id)!;
  return { inviter: `<@${id}>`, invitername: name, invites: (counted + waiting).toLocaleString('en-US') };
}

const isIgnored = ({ settings }: Desk, guild: Guild, id: string) => settings.ignoredRoles.some((role) => guild.members.cache.get(id)?.roles.cache.has(role));

/** Everyone who invited someone, the best first. days: only counts who joined in that time. */
export async function ranking(desk: Desk, guild: Guild, days = 0): Promise<Score[]> {
  const scores = invites(desk.store).scores(guild.id, desk.settings, days ? Date.now() - days * DAY : 0);
  if (!desk.settings.ignoredRoles.length) return scores;
  // Their roles are only known once the bot has seen them.
  const unseen = scores.map(({ id }) => id).filter((id) => !guild.members.cache.has(id)).slice(0, 100);
  if (unseen.length) await guild.members.fetch({ user: unseen, time: 1500 }).catch(() => {});
  return scores.filter(({ id }) => !isIgnored(desk, guild, id));
}

/** Gives and takes roles where a count changed: someone stayed long enough, someone left, or the settings are different. */
export async function syncRewards(desk: Desk, guild: Guild) {
  const { settings, store } = desk;
  const data = invites(store);
  const before = data.totals(guild.id);
  for (const { id, counted } of data.scores(guild.id, settings)) {
    const old = before.get(id);
    if (old?.is_checked && old.total === counted) continue;
    // Saved first, so that something that fails can't fail again every minute.
    data.saveTotal(guild.id, id, counted);
    if (!settings.rewards.length) continue;
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member || isIgnored(desk, guild, id)) continue;
    const earned = settings.rewards.filter((r) => r.count <= counted);
    const highest = Math.max(...earned.map((r) => r.count));
    const kept = new Set(earned.filter((r) => !settings.replace || r.count === highest).flatMap((r) => r.roles));
    // Only what the count itself passed on its way down. Someone may have the same role for another reason.
    const lost = settings.lose ? settings.rewards.filter((r) => r.count > counted && r.count <= (old?.total ?? 0)) : [];
    const add = givable(guild, kept).filter((role) => !member.roles.cache.has(role));
    const remove = givable(guild, new Set([...lost, ...(settings.replace ? earned : [])].flatMap((r) => r.roles))).filter((role) => !kept.has(role) && member.roles.cache.has(role));
    if (!add.length && !remove.length) continue;
    try {
      if (add.length) await member.roles.add(add, `${counted} invites`);
      if (remove.length) await member.roles.remove(remove, `${counted} invites`);
      const list = (ids: string[]) => ids.map((role) => `<@&${role}>`).join(' ');
      log(store, guild, 'invites', { title: 'Invite Rewards Changed', action: [`${counted} ${counted === 1 ? 'invite' : 'invites'}`, add.length && `Added ${list(add)}`, remove.length && `Removed ${list(remove)}`].filter(Boolean).join('. '), who: member });
    } catch (error) {
      logFailure(store, guild, 'invites', error, { who: member });
    }
  }
}

/** Finds those who left while the bot was off. */
export async function findGone({ store }: Desk, guild: Guild) {
  const data = invites(store);
  const ids = data.present(guild.id).filter((id) => !guild.members.cache.has(id));
  for (let i = 0; i < ids.length; i += 100) {
    const some = ids.slice(i, i + 100);
    // Without a full answer nobody is taken for gone.
    const there = await guild.members.fetch({ user: some }).catch(() => null);
    if (!there) return;
    for (const id of some) if (!there.has(id)) data.leave(guild.id, id, 0);
  }
}
