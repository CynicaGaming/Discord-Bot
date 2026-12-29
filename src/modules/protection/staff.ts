import { setTimeout as sleep } from 'node:timers/promises';
import { AuditLogEvent as A, type Guild, type GuildAuditLogsEntry, type GuildMember } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { log, logFailure } from '../../core/log.ts';
import { spaced } from '../../core/form.ts';
import { fail } from '../../core/output.ts';
import { hasPowers, powersIn } from '../../core/roles.ts';
import { inTurn } from '../../core/turns.ts';
import { alert, LOG_ONLY, NAME, undoButton, type Desk } from './alert.ts';
import { records } from './data.ts';

/** How long the module that carried out a command may take to write down who used it. Shorter in tests. */
export const patience = { ms: 1500 };

const LIMITS = {
  deletions: { title: 'Mass Deletion Detected', what: 'channels and roles deleted' },
  creations: { title: 'Mass Creation Detected', what: 'channels and roles created' },
  removals: { title: 'Mass Kick or Ban Detected', what: 'members kicked or banned' },
  grants: { title: 'Mass Power Grant Detected', what: 'moderator powers granted' },
} as const;
type Limit = keyof typeof LIMITS;

const WATCHED = new Map<A, Limit>([
  [A.ChannelDelete, 'deletions'], [A.RoleDelete, 'deletions'],
  [A.ChannelCreate, 'creations'], [A.RoleCreate, 'creations'],
  [A.MemberKick, 'removals'], [A.MemberBanAdd, 'removals'], [A.MemberPrune, 'removals'],
]);

/** When each person did something that is limited. */
const recent = new Map<string, number[]>();
/** Who was reported, and when. What else they do in the next minutes is acted on, but not told again if there is nothing new. */
const told = new Map<string, number>();
const QUIET = 10 * 60_000;

const memberOf = (guild: Guild, id: string) =>
  guild.members.fetch(id).catch((error) => {
    if (error?.code === 10007) return null;
    throw error;
  });

/** A module of this bot kicks and bans in its own name. The record says whose command it was, or null if nobody's. */
async function behind({ store }: Desk, guild: Guild, targetId: string | null, now: number) {
  await sleep(patience.ms);
  const [last] = targetId ? cases(store).of(guild.id, targetId, 1) : [];
  return last && last.at > now - 5000 ? last.by_id : null;
}

/** What moderator powers someone just handed out, in words, or null. */
function granted({ action, changes, targetId }: GuildAuditLogsEntry, guild: Guild) {
  const all = changes as { key: string; old?: unknown; new?: unknown }[];
  if (action === A.MemberRoleUpdate) {
    const added = all.filter((c) => c.key === '$add').flatMap((c) => c.new as { id: string }[]);
    const strong = added.filter(({ id }) => hasPowers(guild.roles.cache.get(id)?.permissions.bitfield ?? 0n));
    return strong.length ? `Gave ${strong.map(({ id }) => `<@&${id}>`).join(' ')} to <@${targetId}>` : null;
  }
  const change = action === A.RoleUpdate && all.find((c) => c.key === 'permissions');
  const powers = change ? powersIn(BigInt(String(change.new ?? 0)) & ~BigInt(String(change.old ?? 0))) : [];
  return powers.length ? `Added ${spaced(powers)} to ${targetId === guild.id ? '@everyone' : `<@&${targetId}>`}` : null;
}

export async function watch(desk: Desk, audit: GuildAuditLogsEntry, guild: Guild, now = Date.now()) {
  const { settings, store } = desk;
  const { action, targetId } = audit;
  if (!settings.guard || !audit.executorId) return;
  const isOurs = audit.executorId === guild.client.user.id;
  if (action === A.BotAdd) return isOurs || !settings.bots || !targetId ? undefined : checkBot(desk, guild, audit.executorId, targetId);
  const grant = granted(audit, guild);
  const limit = WATCHED.get(action) ?? (grant ? 'grants' : undefined);
  if (!limit) return;
  const who = !isOurs ? audit.executorId : limit === 'removals' ? await behind(desk, guild, targetId, now) : null;
  if (!who || who === guild.ownerId || settings.trustedMembers.includes(who)) return;

  const span = settings.staffSeconds * 1000;
  for (const [key, times] of recent) if (now - times.at(-1)! > 3_600_000) recent.delete(key);
  const key = `${guild.id}:${who}:${limit}`;
  // Pruning removes many at once.
  const amount = action === A.MemberPrune ? Math.min(1000, Number((audit.extra as { removed?: number } | null)?.removed ?? 1)) : 1;
  const times = [...(recent.get(key) ?? []).filter((at) => now - at <= span), ...Array<number>(amount).fill(now)];
  const isOver = times.length >= settings[limit];
  if (isOver) recent.delete(key);
  else if (amount) recent.set(key, times);
  if (grant) {
    // One is enough for an attacker to go on from another account, so each is reported.
    const by = await memberOf(guild, who);
    if (by && isTrusted(desk, by)) return;
    log(store, guild, 'protection', { title: 'Moderator Powers Granted', level: 'warning', action: grant, who: by ?? who });
  }
  if (!isOver) return;
  await inTurn(`protection ${guild.id} ${who}`, () => stop(desk, guild, who, LIMITS[limit].title, `${times.length} ${LIMITS[limit].what} within ${settings.staffSeconds} seconds`, now));
}

const isTrusted = ({ settings }: Desk, member: GuildMember) => settings.trustedMembers.includes(member.id) || settings.trustedRoles.some((id) => member.roles.cache.has(id));

async function stop(desk: Desk, guild: Guild, id: string, title: string, found: string, now: number) {
  const { settings, store } = desk;
  const member = await memberOf(guild, id);
  if (member && isTrusted(desk, member)) return;
  const key = `${guild.id}:${id}`;
  for (const [old, at] of told) if (now - at > QUIET) told.delete(old);
  const isNew = !told.has(key);
  told.set(key, now);

  if (settings.logOnly || !member) {
    if (isNew) alert(desk, guild, { title, who: member ?? id, action: `${found}\n${settings.logOnly ? LOG_ONLY : 'Already left the server'}` });
    return;
  }
  if (member.user.bot && member.kickable) {
    await member.kick(title);
    cases(store).add(guild.id, 'kick', member, NAME, title);
    return alert(desk, guild, { title, who: member, action: `${found}\nKicked` });
  }
  const roles = [...member.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed);
  const taken = roles.filter((r) => r.editable).map((r) => r.id);
  // What still gives them power afterwards.
  let left = [...member.roles.cache.values()].filter((r) => !taken.includes(r.id) && hasPowers(r.permissions.bitfield)).map((r) => (r.id === guild.id ? '@everyone' : `<@&${r.id}>`));
  if (!taken.length && !isNew) return;
  const actId = records(store).start(guild.id, now);
  let done = '';
  if (taken.length) {
    // First, so that it can be undone whatever happens next.
    records(store).add(actId, { userId: id, what: 'roles', roles: taken });
    try {
      await member.roles.remove(taken, title);
      done = `Removed ${taken.map((r) => `<@&${r}>`).join(' ')}`;
    } catch (error) {
      records(store).remove(actId, id);
      logFailure(store, guild, 'protection', error, { who: member });
      left = [...left, ...taken.map((r) => `<@&${r}>`)];
    }
  }
  alert(desk, guild, {
    title, who: member,
    action: [found, done, left.length && `Couldn't remove ${left.join(' ')}: check the bot's role and permissions`].filter(Boolean).join('\n'),
    buttons: done ? [undoButton(actId)] : [],
  });
}

async function checkBot(desk: Desk, guild: Guild, by: string, botId: string) {
  if (by === guild.ownerId) return;
  const adder = await memberOf(guild, by);
  if (adder && isTrusted(desk, adder)) return;
  const bot = await memberOf(guild, botId);
  // Trusting a bot is approving it.
  if (!bot || isTrusted(desk, bot)) return;
  const report = (done: string) => alert(desk, guild, { title: 'Unapproved Bot Added', who: bot, action: `Added by <@${by}>\n${done}` });
  if (desk.settings.logOnly) return report(LOG_ONLY);
  await bot.kick(`Added by ${adder?.user.username ?? by} without approval`).then(
    () => report('Kicked'),
    (error) => {
      fail('protection', `Couldn't kick a bot from ${guild.name}`, error);
      report("Couldn't kick: check the bot's role and permissions");
    },
  );
}
