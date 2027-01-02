// Everything that can happen to a giveaway, for Discord and the website alike.
import { randomInt } from 'node:crypto';
import type { GuildMember } from 'discord.js';
import { isLink } from '../../core/fill.ts';
import { deleteEach } from '../../core/bulk.ts';
import { denied, FormError, readSettings } from '../../core/form.ts';
import { log, logFailure } from '../../core/log.ts';
import { lengthOf } from '../../core/messages.ts';
import type { AnyModule } from '../../core/module.ts';
import { isAllowed } from '../../core/roles.ts';
import { DAY, inWords } from '../../core/time.ts';
import { inTurn } from '../../core/turns.ts';
import { giveaways, type Giveaway, type Status } from './data.ts';
import { announcement, congratulations, mentions, privately, requirements, textChannel, unlessGone, type Desk } from './post.ts';
import { newFields, type NewGiveaway } from './settings.ts';

/** How long new entries are collected before the message is edited, or a rush would hit Discord's limit. Shorter in tests. */
export const patience = { ms: 2500 };

const form = { id: 'giveaways', settings: newFields } as unknown as AnyModule;
/** Checks what someone entered for a new giveaway. Nothing in it is trusted. */
export function readNew({ store }: Desk, member: GuildMember, input: unknown, enabled = true) {
  const read = readSettings(form, input, { member, before: { enabled, settings: {} }, store, enabled, isTaken: () => false }) as unknown as NewGiveaway;
  if (read.image && !isLink(read.image)) throw new FormError('Image Link must start with https://.', 'Check Your Entry');
  if (lengthOf(read.length, read.unit) > 365 * DAY) throw new FormError('A giveaway can last up to 365 days.', 'Check Your Entry');
  return read;
}
export const endOf = ({ length, unit }: NewGiveaway, now = Date.now()) => (length ? now + lengthOf(length, unit) : null);

export async function start(desk: Desk, host: GuildMember, input: unknown) {
  const { store, guild } = desk;
  const { prize, description, image, winners, channel: channelId, ...time } = readNew(desk, host, input);
  const channel = textChannel(guild, channelId ?? '');
  if (!channelId || !channel) throw new FormError('Select a channel for the giveaway.', 'Check Your Entry');
  const data = giveaways(store);
  const g = data.add({ guild_id: guild.id, prize, description, image, winners, host_id: host.id, channel_id: channelId, created_at: Date.now(), ends_at: endOf(time as NewGiveaway) });
  const message = await channel.send(announcement(desk, g, 0)).catch((error) => {
    data.drop(guild.id, g.number);
    logFailure(store, guild, 'giveaways', error, { channelId });
    throw new FormError("Discord rejected the announcement. Check the bot's permissions and the image link.", 'Giveaway Not Posted');
  });
  data.posted(guild.id, g.number, message.id);
  log(store, guild, 'giveaways', { title: 'Giveaway Started', action: `${prize}. ${winners} ${winners === 1 ? 'winner' : 'winners'}`, who: host, channelId, url: message.url });
  return { ...g, message_id: message.id };
}

export function find({ store, guild }: Desk, number: number) {
  const g = giveaways(store).get(guild.id, number);
  if (!g?.message_id) throw new FormError('This giveaway was deleted.', 'No Longer Available');
  return g;
}
export const urlOf = (g: Giveaway) => `https://discord.com/channels/${g.guild_id}/${g.channel_id}/${g.message_id}`;

/** Makes the message match what is saved. One that was deleted stays deleted: the giveaway goes on without it. */
async function show(desk: Desk, number: number) {
  const { store, guild } = desk;
  const data = giveaways(store);
  const g = data.get(guild.id, number);
  if (!g?.message_id) return;
  const message = announcement(desk, g, data.count(guild.id, number), data.winners(guild.id, number));
  await textChannel(guild, g.channel_id)?.messages.edit(g.message_id, message).catch(unlessGone);
}
const turn = <T>({ guild }: Desk, number: number, work: () => Promise<T>) => inTurn(`giveaway ${guild.id} ${number}`, work);
/** What is saved counts, even if Discord doesn't take the message. */
const showOrLog = (desk: Desk, g: Giveaway) => show(desk, g.number).catch((error) => logFailure(desk.store, desk.guild, 'giveaways', error, { channelId: g.channel_id }));

const waiting = new Set<string>();
function showSoon(desk: Desk, g: Giveaway) {
  const key = `${g.guild_id} ${g.number}`;
  if (waiting.has(key)) return;
  waiting.add(key);
  setTimeout(() => {
    waiting.delete(key);
    void turn(desk, g.number, () => showOrLog(desk, g));
  }, patience.ms).unref();
}

const requireOpen = (g: Giveaway) => {
  if (g.status !== 'open' || (g.ends_at && g.ends_at <= Date.now())) throw new FormError(g.status === 'cancelled' ? 'This giveaway was cancelled.' : 'This giveaway has ended.', 'Giveaway Closed');
};

/** Returns false if they had joined before. */
export function join(desk: Desk, member: GuildMember, number: number) {
  const { settings, store, guild } = desk;
  const g = find(desk, number);
  requireOpen(g);
  if (!isAllowed(settings, member)) throw denied('join giveaways');
  if (Date.now() - member.user.createdTimestamp < settings.age * DAY) throw new FormError(`Your Discord account must be at least ${inWords(settings.age * DAY)} old to join.`, "Can't Join Yet");
  if (settings.stay && Date.now() - (member.joinedTimestamp ?? Date.now()) < settings.stay * DAY) throw new FormError(`You must have been in this server for at least ${inWords(settings.stay * DAY)} to join.`, "Can't Join Yet");
  const facts = store.facts(member);
  for (const { key, least, module, what } of requirements(settings)) {
    // Shown rather than ignored, or a prize could go to someone who was never meant to get it.
    if (!(key in facts)) throw new FormError(`This giveaway depends on ${module}, which isn't installed. Contact an administrator.`, "Can't Join Yet");
    const has = Number(facts[key].replaceAll(',', ''));
    if (has < least) throw new FormError(`To join, you need ${what}. You have ${has.toLocaleString('en-US')}.`, "Can't Join Yet");
  }
  const isNew = giveaways(store).join(guild.id, number, member.id);
  if (isNew) showSoon(desk, g);
  return isNew;
}

export function leave(desk: Desk, userId: string, number: number) {
  const g = find(desk, number);
  requireOpen(g);
  if (!giveaways(desk.store).leave(desk.guild.id, number, userId)) throw new FormError("You haven't joined this giveaway, so there is nothing to leave.", 'Not Joined');
  showSoon(desk, g);
}

/** How many entries a member has. */
export const entriesOf = ({ settings }: Pick<Desk, 'settings'>, { roles }: GuildMember) => settings.bonus.reduce((sum, b) => sum + (b.roles.some((id) => roles.cache.has(id)) ? b.extra : 0), 1);

const WAITING: Status[] = ['open', 'closed'];
const byWhom = (by: GuildMember | null) => by && `By <@${by.id}>`;

/** Whoever is still here and still allowed, drawn at random. */
async function draw(desk: Desk, number: number, wanted: number) {
  const { settings, store, guild } = desk;
  const most = settings.bonus.reduce((sum, b) => sum + b.extra, 1);
  const seen = new Map<string, GuildMember | null>();
  const left = giveaways(store).candidates(guild.id, number);
  const picked: GuildMember[] = [];
  while (left.length && picked.length < wanted) {
    const at = randomInt(left.length);
    const id = left[at];
    const member = seen.get(id) ?? await guild.members.fetch({ user: id, force: true }).catch((error) => {
      // They left. Anything else is Discord's fault, and must cost nobody the prize.
      if (error?.code === 10007 || error?.code === 10013) return null;
      throw error;
    });
    const isIn = !!member && isAllowed(settings, member);
    seen.set(id, member);
    // Someone with the most entries always counts, and with half of them every other time. Fair, without asking Discord about everyone.
    if (isIn && randomInt(most) >= entriesOf(desk, member)) continue;
    left[at] = left.at(-1)!;
    left.pop();
    if (isIn) picked.push(member);
  }
  return picked;
}

/** Picks the winners, or one more in place of `instead`. by: null when the time is up. */
export const pick = (desk: Desk, number: number, by: GuildMember | null, instead: string | null = null) =>
  turn(desk, number, async () => {
    const { settings, store, guild } = desk;
    const data = giveaways(store);
    const g = find(desk, number);
    if (g.status === 'cancelled') throw new FormError('This giveaway was cancelled.', 'Giveaway Closed');
    if (!instead && g.status === 'done') throw new FormError('A winner was already picked. Select **Pick Again** to replace one.', 'Already Picked');
    if (instead && !data.winners(guild.id, number).includes(instead)) throw new FormError('This member was already replaced as a winner.', 'Already Replaced');
    // Nobody can join while it is being drawn.
    const endsAt = Math.min(g.ends_at ?? Infinity, Date.now());
    if (g.status === 'open') data.setStatus(guild.id, number, 'closed', endsAt);
    const back = () => g.status === 'open' && data.setStatus(guild.id, number, 'open', g.ends_at);
    const picked = await draw(desk, number, instead ? 1 : g.winners).catch((error) => {
      back();
      logFailure(store, guild, 'giveaways', error);
      throw new FormError("Discord didn't respond, so nobody was picked. Try again in a moment.", 'No Winner Picked');
    });
    if (!picked.length) {
      back();
      throw new FormError(`Nobody ${instead ? 'else ' : ''}who joined can win. They may have left the server or no longer meet the requirements.`, 'No Winner Picked');
    }
    if (instead) data.mark(guild.id, number, instead, 2);
    for (const { id } of picked) data.mark(guild.id, number, id, 1);
    data.setStatus(guild.id, number, 'done', endsAt);
    const ids = picked.map((m) => m.id);
    log(store, guild, 'giveaways', { title: instead ? 'Winner Replaced' : 'Winners Picked', action: [g.prize, `${mentions(ids)}${instead ? ` instead of <@${instead}>` : ''}`, byWhom(by)].filter(Boolean).join('\n'), who: by, channelId: g.channel_id, url: urlOf(g) });

    await showOrLog(desk, g);
    const channel = textChannel(guild, g.channel_id);
    await channel?.send({ ...congratulations(desk, g.prize, data.count(guild.id, number), ids), reply: { messageReference: g.message_id!, failIfNotExists: false } }).catch((error) => logFailure(store, guild, 'giveaways', error, { channelId: g.channel_id }));
    // Many people don't accept private messages, and that's fine.
    if (settings.tell) await Promise.all(picked.map((m) => m.user.send(privately(desk, g.prize, m, urlOf(g))).catch(() => {})));
    return picked;
  });

/** Nobody can join anymore. by: null when the time is up. */
export async function end(desk: Desk, number: number, by: GuildMember | null) {
  const { settings, store, guild } = desk;
  const g = find(desk, number);
  if (g.status !== 'open') throw new FormError('This giveaway has already ended.', 'Giveaway Closed');
  giveaways(store).setStatus(guild.id, number, 'closed', Math.min(g.ends_at ?? Infinity, Date.now()));
  log(store, guild, 'giveaways', { title: 'Giveaway Ended', action: [g.prize, byWhom(by)].filter(Boolean).join('\n'), who: by, channelId: g.channel_id, url: urlOf(g) });
  if (settings.autoPick) {
    try {
      return await pick(desk, number, by);
    } catch (error) {
      if (!(error instanceof FormError)) throw error;
      log(store, guild, 'giveaways', { title: 'No Winner Picked', level: 'warning', action: `${g.prize}\n${error.message}`, channelId: g.channel_id, url: urlOf(g) });
    }
  }
  await turn(desk, number, () => showOrLog(desk, g));
  return [];
}

export const cancel = (desk: Desk, number: number, by: GuildMember) =>
  turn(desk, number, async () => {
    const { store, guild } = desk;
    const g = find(desk, number);
    if (!WAITING.includes(g.status)) throw new FormError(g.status === 'done' ? "A winner was already picked, so this giveaway can't be cancelled." : 'This giveaway was already cancelled.', 'Giveaway Closed');
    giveaways(store).setStatus(guild.id, number, 'cancelled', g.ends_at);
    log(store, guild, 'giveaways', { title: 'Giveaway Cancelled', action: [g.prize, byWhom(by)].join('\n'), who: by, channelId: g.channel_id, url: urlOf(g) });
    await showOrLog(desk, g);
  });

const erase = (desk: Desk, number: number) =>
  turn(desk, number, async () => {
    const { store, guild } = desk;
    const g = find(desk, number);
    await textChannel(guild, g.channel_id)?.messages.delete(g.message_id!).catch(unlessGone);
    giveaways(store).drop(guild.id, number);
    return g;
  });
export async function remove(desk: Desk, number: number, by: GuildMember) {
  const g = await erase(desk, number);
  log(desk.store, desk.guild, 'giveaways', { title: 'Giveaway Deleted', action: `${g.prize}\nBy <@${by.id}>`, who: by, channelId: g.channel_id });
}
/** What was selected on the website, as one entry in the log. */
export async function removeAll(desk: Desk, numbers: unknown, by: GuildMember) {
  const gone = await deleteEach(desk, 'giveaways', numbers, (number) => erase(desk, number));
  if (gone.length) log(desk.store, desk.guild, 'giveaways', { title: gone.length === 1 ? 'Giveaway Deleted' : 'Giveaways Deleted', action: `${gone.map((g) => g.prize).join('\n').slice(0, 1000)}\nBy <@${by.id}>`, who: by });
  return { deleted: gone.length };
}

/** Ends those whose time is up, also if that was while the bot was off. */
export function endDue(desk: Desk, now = Date.now()) {
  for (const { number } of giveaways(desk.store).due(desk.guild.id, now)) void end(desk, number, null).catch((error) => logFailure(desk.store, desk.guild, 'giveaways', error));
}
