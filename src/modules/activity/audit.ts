// What Discord's audit log says about who did what, turned into entries for ours.
import { AuditLogEvent as A, AuditLogOptionsType, PermissionsBitField, type Guild, type GuildAuditLogsEntry } from 'discord.js';
import { MINUTE } from '../../core/time.ts';
import { spaced } from '../../core/form.ts';
import type { Entry } from '../../core/log.ts';
import { hasPowers } from '../../core/roles.ts';
import { inWords } from '../../core/time.ts';
import type { EventKey } from './settings.ts';

type Change = { key: string; old?: unknown; new?: unknown };
/** members: what people may change about themselves too. about: 'member' when it happened to someone. Otherwise only who did it matters. */
type Kind = { tab: 'messages' | 'members' | 'moderation' | 'server'; key: EventKey; title: string; about?: 'member'; level?: Entry['level']; icon?: string };

const server = (key: EventKey, title: string, icon = '', level?: Entry['level']): Kind => ({ tab: 'server', key, title, icon, level });
const moderation = (key: EventKey, title: string, level?: Entry['level']): Kind => ({ tab: 'moderation', key, title, about: 'member', level });
const flagged = moderation('blocked', 'Flagged by AutoMod', 'warning');

const KINDS: Partial<Record<A, Kind>> = {
  [A.MemberBanAdd]: moderation('banned', 'User Banned', 'warning'),
  [A.MemberBanRemove]: moderation('unbanned', 'User Unbanned'),
  [A.MemberKick]: moderation('kicks', 'User Kicked', 'warning'),
  [A.MemberPrune]: { tab: 'moderation', key: 'kicks', title: 'Inactive Users Kicked', level: 'warning' },
  [A.MemberMove]: moderation('moved', 'User Moved'),
  [A.MemberDisconnect]: moderation('disconnected', 'User Disconnected'),
  [A.AutoModerationBlockMessage]: flagged,
  [A.AutoModerationFlagToChannel]: flagged,
  [A.AutoModerationUserCommunicationDisabled]: flagged,
  [A.MessagePin]: { tab: 'messages', key: 'pinned', title: 'Message Pinned' },
  [A.MessageUnpin]: { tab: 'messages', key: 'unpinned', title: 'Message Unpinned' },

  [A.ChannelCreate]: server('channelAdded', 'Channel Added', '#'),
  [A.ChannelUpdate]: server('channelModified', 'Channel Modified', '#'),
  [A.ChannelDelete]: server('channelDeleted', 'Channel Deleted', '#', 'warning'),
  [A.StageInstanceCreate]: server('stageStarted', 'Stage Started'),
  [A.StageInstanceDelete]: server('stageEnded', 'Stage Ended'),
  [A.ChannelOverwriteCreate]: server('permissions', 'Channel Permissions Modified', '#'),
  [A.ChannelOverwriteUpdate]: server('permissions', 'Channel Permissions Modified', '#'),
  [A.ChannelOverwriteDelete]: server('permissions', 'Channel Permissions Modified', '#'),
  // Added would be a role that a member was given.
  [A.RoleCreate]: server('roleCreated', 'Role Created', '@'),
  [A.RoleUpdate]: server('roleModified', 'Role Modified', '@'),
  [A.RoleDelete]: server('roleDeleted', 'Role Deleted', '@', 'warning'),
  [A.GuildUpdate]: server('server', 'Server Settings Modified'),
  [A.OnboardingUpdate]: server('server', 'Onboarding Modified'),
  [A.OnboardingPromptCreate]: server('server', 'Onboarding Question Added'),
  [A.OnboardingPromptUpdate]: server('server', 'Onboarding Question Modified'),
  [A.OnboardingPromptDelete]: server('server', 'Onboarding Question Deleted'),
  [A.AutoModerationRuleCreate]: server('server', 'AutoMod Rule Added'),
  [A.AutoModerationRuleUpdate]: server('server', 'AutoMod Rule Modified'),
  [A.AutoModerationRuleDelete]: server('server', 'AutoMod Rule Deleted', '', 'warning'),
  [A.ApplicationCommandPermissionUpdate]: server('commandPermissions', 'Command Permissions Modified'),
  [A.BotAdd]: { tab: 'server', key: 'botAdded', title: 'Bot Added', about: 'member', level: 'warning' },
  [A.IntegrationCreate]: server('integrationAdded', 'Integration Added', '', 'warning'),
  [A.IntegrationDelete]: server('integrationDeleted', 'Integration Deleted'),
  [A.WebhookCreate]: server('webhookAdded', 'Webhook Added', '', 'warning'),
  [A.WebhookUpdate]: server('webhookModified', 'Webhook Modified'),
  [A.WebhookDelete]: server('webhookDeleted', 'Webhook Deleted'),
  [A.EmojiCreate]: server('emojiAdded', 'Emoji Added'),
  [A.EmojiUpdate]: server('emojiModified', 'Emoji Modified'),
  [A.EmojiDelete]: server('emojiDeleted', 'Emoji Deleted'),
  [A.StickerCreate]: server('emojiAdded', 'Sticker Added'),
  [A.StickerUpdate]: server('emojiModified', 'Sticker Modified'),
  [A.StickerDelete]: server('emojiDeleted', 'Sticker Deleted'),
  [A.SoundboardSoundCreate]: server('emojiAdded', 'Sound Added'),
  [A.SoundboardSoundUpdate]: server('emojiModified', 'Sound Modified'),
  [A.SoundboardSoundDelete]: server('emojiDeleted', 'Sound Deleted'),
  [A.InviteCreate]: server('inviteAdded', 'Invite Added'),
  [A.InviteDelete]: server('inviteDeleted', 'Invite Deleted'),
  [A.ThreadCreate]: server('threadAdded', 'Thread Added'),
  [A.ThreadUpdate]: server('threadModified', 'Thread Modified'),
  [A.ThreadDelete]: server('threadDeleted', 'Thread Deleted'),
  [A.GuildScheduledEventCreate]: server('eventAdded', 'Event Added'),
  [A.GuildScheduledEventUpdate]: server('eventModified', 'Event Modified'),
  [A.GuildScheduledEventDelete]: server('eventDeleted', 'Event Deleted'),
};

/** What AutoMod did about it. */
const DONE: Partial<Record<A, string>> = {
  [A.AutoModerationBlockMessage]: 'Blocked the message',
  [A.AutoModerationFlagToChannel]: 'Sent an alert',
  [A.AutoModerationUserCommunicationDisabled]: 'Timed out the member',
};

/** Discord's names for settings that don't explain themselves. The others are only spelled out. */
const LABELS: Record<string, string> = {
  nsfw: 'Age-Restricted',
  rate_limit_per_user: 'Slowmode Seconds',
  default_auto_archive_duration: 'Archive Threads After Minutes',
  parent_id: 'Category',
  hoist: 'Displayed Separately',
  mentionable: 'Mentionable by Everyone',
  icon_hash: 'Icon',
  avatar_hash: 'Picture',
  splash_hash: 'Invite Background',
  banner_hash: 'Banner',
  owner_id: 'Owner',
  vanity_url_code: 'Custom Invite Link',
  mfa_level: 'Two-Factor Login for Moderators',
  explicit_content_filter: 'Explicit Image Filter',
  code: 'Invite',
  max_uses: 'Maximum Uses',
  max_age: 'Expires After Seconds',
};
/** Says nothing by itself, or is written another way. */
const SKIPPED = new Set(['id', 'type', 'position', 'permissions', 'permissions_new', 'allow', 'allow_new', 'deny', 'deny_new', 'permission_overwrites', 'colors', '$add', '$remove', 'uses', 'inviter_id', 'asset', 'guild_id', 'application_id', 'flags', 'available', 'format_type', 'temporary', 'user_id', 'sound_id']);

const labelOf = (key: string) => LABELS[key] ?? key.replace(/_id$/, '').split('_').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');

/** A value as words, or null if it can't be shown in a few. */
function shown(key: string, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return 'None';
  if (/hash$/.test(key)) return null;
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (key === 'color') return `#${Number(value).toString(16).padStart(6, '0')}`;
  if (key === 'owner_id') return `<@${value}>`;
  if (/(parent|channel)_id$/.test(key)) return `<#${value}>`;
  if (typeof value === 'object' || /_id$/.test(key)) return null;
  const text = String(value);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

function changesIn(changes: Change[], isNew: boolean) {
  return changes.flatMap(({ key, old, new: now }) => {
    if (SKIPPED.has(key) || (isNew && (key === 'name' || now === false || now === 0 || now === ''))) return [];
    const [before, after] = [shown(key, old), shown(key, now)];
    if (before === null || after === null) return isNew ? [] : [`${labelOf(key)} Changed`];
    if (before === after) return [];
    return [isNew ? `${labelOf(key)}: ${after}` : `${labelOf(key)}: ${before} → ${after}`];
  });
}

const bits = (value: unknown) => BigInt((value as string | number | undefined) ?? 0);
const list = (value: bigint) => spaced(new PermissionsBitField(value).toArray());
/** Which permissions came and went between two sets. */
function between(label: string, changes: Change[], ...keys: string[]) {
  const change = changes.find((c) => keys.includes(c.key));
  if (!change) return { lines: [], added: 0n };
  const [before, after] = [bits(change.old), bits(change.new)];
  const added = after & ~before;
  const removed = before & ~after;
  return { lines: [added && `${label}: ${list(added)}`, removed && `No Longer ${label}: ${list(removed)}`].filter((l) => !!l) as string[], added };
}


type Found = Kind & { entry: Entry & { who: string | null } };

/** The entries for our log, and the setting each belongs to. None for what nobody asked about. `who` is an id. */
export function describe(audit: GuildAuditLogsEntry, guild: Guild): Found[] {
  if (audit.action !== A.MemberRoleUpdate) return [describeOne(audit)].filter((found) => !!found);
  // Roles can come and go at once.
  return (['$add', '$remove'] as const).flatMap((key) => {
    const roles = ((audit.changes as Change[]).find((c) => c.key === key)?.new as { id: string; name: string }[]) ?? [];
    if (!roles.length) return [];
    const isNew = key === '$add';
    const isPowerful = isNew && roles.some(({ id }) => hasPowers(guild.roles.cache.get(id)?.permissions.bitfield ?? 0n));
    const kind: Kind = { ...moderation(isNew ? 'roleAdded' : 'roleRemoved', isNew ? 'Role Added' : 'Role Removed', isPowerful ? 'warning' : undefined), tab: 'members' };
    return [finish(audit, kind, kind.level, [roles.map((r) => `@${r.name}`).join(', ')])];
  });
}

function finish({ reason, executorId, targetId, extra }: GuildAuditLogsEntry, kind: Kind, level: Entry['level'], lines: string[], channelId?: string): Found {
  const isAbout = kind.about === 'member';
  if (isAbout && executorId && executorId !== targetId && !(extra as any)?.autoModerationRuleName) lines.push(`By <@${executorId}>`);
  if (reason) lines.push(`Reason: ${reason}`);
  return { ...kind, entry: { title: kind.title, level, action: lines.join('\n'), who: isAbout ? targetId : executorId, channelId } };
}

function describeOne(audit: GuildAuditLogsEntry): Found | null {
  const { action, targetId } = audit;
  const changes = audit.changes as Change[];
  const extra = audit.extra as any;
  let kind = KINDS[action];
  const lines: string[] = [];
  let channelId: string | undefined;
  let level = kind?.level;

  if (action === A.MemberUpdate) {
    const find = (key: string) => changes.find((c) => c.key === key);
    const [until, nick, mute, deaf] = ['communication_disabled_until', 'nick', 'mute', 'deaf'].map(find);
    if (until) {
      const left = Date.parse(String(until.new ?? '')) - Date.now();
      kind = left > 0 ? moderation('timeouts', 'User Timed Out', 'warning') : moderation('timeouts', 'User Timeout Removed');
      // Discord counts from a moment ago, which would turn an hour into 59 minutes.
      if (left > 0) lines.push(`For ${inWords(left + MINUTE)}`);
    } else if (nick) {
      kind = { tab: 'members', key: 'nicknames', title: 'Nickname Modified', about: 'member' };
      lines.push(`${nick.old ?? 'None'} → ${nick.new ?? 'None'}`);
    } else if (mute || deaf) {
      const { new: isOn } = (mute ?? deaf)!;
      kind = mute ? moderation('muted', isOn ? 'User Muted' : 'User Unmuted') : moderation('deafened', isOn ? 'User Deafened' : 'User Undeafened');
    }
    level = kind?.level;
  }
  if (!kind) return null;

  if (action === A.MemberPrune) {
    lines.push(`${extra.removed} members inactive for ${extra.days} days`);
  } else if (action === A.MemberMove || action === A.MemberDisconnect) {
    // Discord leaves out who it was. index.ts fills that in when it can tell.
    lines.push(`${extra.count} ${extra.count === 1 ? 'user' : 'users'}`);
    channelId = extra.channel?.id;
  } else if (action === A.MessagePin || action === A.MessageUnpin) {
    channelId = extra.channel.id;
    if (targetId) lines.push(`Written by <@${targetId}>`);
  } else if (extra?.autoModerationRuleName) {
    lines.push(DONE[action]!, `Rule: ${extra.autoModerationRuleName}`);
    channelId = extra.channel?.id;
  } else if (kind.tab === 'server' && kind.key !== 'permissions' && !kind.about) {
    const isNew = /(Created|Added)$/.test(kind.title);
    const renamed = changes.find((c) => c.key === 'name');
    const name = (renamed?.new ?? renamed?.old ?? (audit.target as any)?.name) as string | undefined;
    const isGone = /(Deleted|Removed|Ended)$/.test(kind.title);
    if (name && action !== A.GuildUpdate) lines.push(`${kind.icon}${name}`);
    const details = isGone && action !== A.InviteDelete ? [] : changesIn(changes, isNew || isGone);
    lines.push(...details);
    if (kind.icon === '@' && !isGone) {
      const { lines: allowed, added } = between('Allowed', changes, 'permissions', 'permissions_new');
      if (!isNew || hasPowers(added)) lines.push(...allowed);
      if (hasPowers(added)) level = 'warning';
    }
    // Only its place in the list changed, or something nobody can see.
    if (!isNew && !isGone && kind.key !== 'server' && lines.length <= (name ? 1 : 0)) return null;
  }
  if (kind.key === 'permissions') {
    channelId = targetId ?? undefined;
    // A role or a member, or what little is known about one that is gone.
    lines.push(`For ${extra.user || extra.type === AuditLogOptionsType.Member ? `<@${extra.id}>` : `@${String(extra.name).replace(/^@/, '')}`}`);
    if (action === A.ChannelOverwriteDelete) lines.push("Reset to the server's defaults");
    else lines.push(...between('Allowed', changes, 'allow', 'allow_new').lines, ...between('Denied', changes, 'deny', 'deny_new').lines);
  }
  return finish(audit, kind, level, lines, channelId);
}
