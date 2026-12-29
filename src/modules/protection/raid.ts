import { ButtonBuilder, ButtonStyle, type Client, type Guild, type GuildMember, type MessageComponentInteraction } from 'discord.js';
import { cases } from '../../core/cases.ts';
import { log, logFailure } from '../../core/log.ts';
import { fail } from '../../core/output.ts';
import type { Store } from '../../core/store.ts';
import { inWords, MINUTE } from '../../core/time.ts';
import { alert, LOG_ONLY, NAME, requireAdministrator, undoButton, type Desk } from './alert.ts';
import { lockdowns, records, type Done, type Lockdown } from './data.ts';

const REASON = 'Joined during a raid';
const WORDS = { none: '', timeout: 'timed out', kick: 'kicked', ban: 'banned' };

/** Who joined a moment ago, for each server. */
const recent = new Map<string, { member: GuildMember; at: number }[]>();

/** Discord allows a day at most, and it ends by itself should the bot be gone. Whoever paused them for longer keeps that. */
async function pauseInvites({ store }: Desk, guild: Guild, lockdown: Lockdown) {
  const { invitesDisabledUntil, dmsDisabledUntil } = guild.incidentsData ?? {};
  if ((invitesDisabledUntil?.getTime() ?? 0) >= lockdown.until) return;
  await guild.setIncidentActions({ invitesDisabledUntil: lockdown.until, ...(dmsDisabledUntil && { dmsDisabledUntil }) });
  const now = lockdowns(store).get(guild.id);
  // It may have ended meanwhile.
  if (now) lockdowns(store).save(guild.id, { ...now, pausedUntil: lockdown.until });
  else await resumeInvites(guild);
}
const resumeInvites = (guild: Guild) => guild.setIncidentActions({ invitesDisabledUntil: null, ...(guild.incidentsData?.dmsDisabledUntil && { dmsDisabledUntil: guild.incidentsData.dmsDisabledUntil }) });

async function punish({ settings, store }: Desk, { actId, dry }: Lockdown, member: GuildMember) {
  const { guild } = member;
  const what = (dry ? 'none' : settings.punish) as Exclude<Done['what'], 'roles'>;
  const length = settings.minutes * MINUTE;
  try {
    if (what === 'timeout') await member.timeout(length, REASON);
    if (what === 'kick') await member.kick(REASON);
    if (what === 'ban') await member.ban({ reason: REASON });
    records(store).add(actId, { userId: member.id, what, roles: [] });
    if (what !== 'none') cases(store).add(guild.id, what, member, NAME, REASON, what === 'timeout' ? length : null);
  } catch (error) {
    logFailure(store, guild, 'protection', error, { who: member });
  }
}

export async function joined(desk: Desk, member: GuildMember, now = Date.now()) {
  const { settings, store } = desk;
  const { guild } = member;
  if (!settings.raid || member.user.bot) return;
  const data = lockdowns(store);
  const until = now + settings.calm * MINUTE;
  const running = data.get(guild.id);
  if (running) {
    // Others may still come in, such as through the server's own link.
    const lockdown = { ...running, until };
    data.save(guild.id, lockdown);
    await punish(desk, lockdown, member);
    if (running.pausedUntil && until - running.pausedUntil > MINUTE) await pauseInvites(desk, guild, lockdown);
    return;
  }
  const wave = [...(recent.get(guild.id) ?? []).filter((j) => now - j.at <= settings.joinSeconds * 1000 && j.member.id !== member.id), { member, at: now }];
  if (wave.length < settings.joins) return void recent.set(guild.id, wave);

  recent.delete(guild.id);
  // Saved before anything is awaited, or the next one to join would start another.
  const lockdown: Lockdown = { actId: records(store).start(guild.id, now), until, pausedUntil: null, dry: Number(settings.logOnly) };
  data.save(guild.id, lockdown);
  const found = `${wave.length} joins within ${settings.joinSeconds} seconds`;
  const { actId } = lockdown;
  if (settings.logOnly) {
    alert(desk, guild, { title: 'Raid Detected', action: `${found}\n${LOG_ONLY}` });
  } else {
    let paused = settings.pause && 'Invites are paused';
    // The invites first: they stop more than any punishment.
    if (settings.pause) await pauseInvites(desk, guild, lockdown).catch((error) => {
      paused = "Couldn't pause invites: check the bot's permissions";
      fail('protection', `Couldn't pause invites in ${guild.name}`, error);
    });
    const punished = settings.punish !== 'none' && `New members are ${WORDS[settings.punish as 'kick']}${settings.punish === 'timeout' ? ` for ${inWords(settings.minutes * MINUTE)}` : ''}`;
    alert(desk, guild, {
      title: 'Raid Detected', action: [found, paused, punished].filter(Boolean).join('\n'),
      buttons: [new ButtonBuilder().setCustomId(`protection:end:${actId}`).setLabel('End Lockdown').setStyle(ButtonStyle.Danger), undoButton(actId)],
    });
  }
  await Promise.all(wave.map((j) => punish(desk, lockdown, j.member)));
}

/** by: who ended it, or nobody. */
export async function end(store: Store, guild: Guild, by?: GuildMember) {
  const lockdown = lockdowns(store).get(guild.id);
  if (!lockdown) return;
  lockdowns(store).drop(guild.id);
  const { actId, dry, pausedUntil } = lockdown;
  const done = records(store).of(actId);
  const what = done.find((d) => d.what !== 'none')?.what as 'kick' | undefined;
  const count = what ? done.filter((d) => d.what !== 'none').length : done.length;
  log(store, guild, 'protection', {
    title: dry ? 'Raid Ended' : 'Lockdown Ended',
    action: [`${count} ${count === 1 ? 'member' : 'members'} ${what ? WORDS[what] : 'joined'}`, dry && LOG_ONLY, by && `By <@${by.id}>`].filter(Boolean).join('\n'),
    buttons: what && what !== 'kick' ? [undoButton(actId)] : [],
  });
  if (pausedUntil) await resumeInvites(guild);
}

export async function endByButton(store: Store, interaction: MessageComponentInteraction<'cached'>, actId: number) {
  requireAdministrator(interaction.member);
  // The button of an earlier raid must not end this one.
  if (lockdowns(store).get(interaction.guildId)?.actId === actId) {
    await interaction.update({ components: [] });
    await end(store, interaction.guild, interaction.member);
  } else await interaction.update({ components: [] });
}

/** Once it has been quiet for long enough. Also while the module is off, or invites could stay paused. */
export async function endOld(client: Client<true>, store: Store, now = Date.now()) {
  for (const guild of client.guilds.cache.values()) {
    if (guild.available && (lockdowns(store).get(guild.id)?.until ?? Infinity) <= now) await end(store, guild).catch((error) => logFailure(store, guild, 'protection', error));
  }
}
