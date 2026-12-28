// What Discord's audit log says about who did what, turned into entries for ours.
import { AuditLogEvent as A, AuditLogOptionsType, PermissionsBitField, type Guild, type GuildAuditLogsEntry } from 'discord.js';
import { spaced } from '../../core/form.ts';
import type { Entry } from '../../core/log.ts';
import { hasPowers } from '../../core/roles.ts';
import { inWords } from '../../core/time.ts';
import type { EventKey } from './settings.ts';

type Change = { key: string; old?: unknown; new?: unknown };
/** about: 'member' when it happened to someone, 'server' when only who did it matters. */
type Tab = 'messages' | 'members' | 'moderation' | 'server';
type Kind = { tab: Tab; key: EventKey; title: string; about?: 'member'; level?: Entry['level']; icon?: string };

const server = (key: EventKey, title: string, icon = '', level?: Entry['level']): Kind => ({ tab: 'server', key, title, icon, level });
const moderation = (key: EventKey, title: string, level?: Entry['level']): Kind => ({ tab: 'moderation', key, title, about: 'member', level });

const KINDS: Partial<Record<A, Kind>> = {
  [A.MemberBanAdd]: moderation('bans', 'Banned', 'warning'),
  [A.MemberBanRemove]: moderation('bans', 'Unbanned'),
  [A.MemberKick]: moderation('kicks', 'Kicked', 'warning'),
  [A.MemberPrune]: { tab: 'moderation', key: 'kicks', title: 'Inactive Members Pruned', level: 'warning' },
  [A.MemberMove]: { tab: 'moderation', key: 'voiceModeration', title: 'Members Moved In Voice' },
  [A.MemberDisconnect]: { tab: 'moderation', key: 'voiceModeration', title: 'Members Disconnected From Voice' },
  [A.AutoModerationBlockMessage]: moderation('blocked', "Blocked By Discord's AutoMod", 'warning'),
  [A.AutoModerationFlagToChannel]: moderation('blocked', "Flagged By Discord's AutoMod", 'warning'),
  [A.AutoModerationUserCommunicationDisabled]: moderation('blocked', "Timed Out By Discord's AutoMod", 'warning'),
  [A.MemberRoleUpdate]: { tab: 'members', key: 'memberRoles', title: 'Roles Changed', about: 'member' },
  [A.MessagePin]: { tab: 'messages', key: 'pins', title: 'Message Pinned' },
  [A.MessageUnpin]: { tab: 'messages', key: 'pins', title: 'Message Unpinned' },

  [A.ChannelCreate]: server('channels', 'Channel Created', '#'),
  [A.ChannelUpdate]: server('channels', 'Channel Changed', '#'),
  [A.ChannelDelete]: server('channels', 'Channel Deleted', '#', 'warning'),
  [A.StageInstanceCreate]: server('channels', 'Stage Started'),
  [A.StageInstanceDelete]: server('channels', 'Stage Ended'),
  [A.ChannelOverwriteCreate]: server('permissions', 'Channel Permissions Changed', '#'),
  [A.ChannelOverwriteUpdate]: server('permissions', 'Channel Permissions Changed', '#'),
  [A.ChannelOverwriteDelete]: server('permissions', 'Channel Permissions Changed', '#'),
  [A.RoleCreate]: server('roles', 'Role Created', '@'),
  [A.RoleUpdate]: server('roles', 'Role Changed', '@'),
  [A.RoleDelete]: server('roles', 'Role Deleted', '@', 'warning'),
  [A.GuildUpdate]: server('server', 'Server Settings Changed'),
  [A.OnboardingUpdate]: server('server', 'Onboarding Changed'),
  [A.OnboardingPromptCreate]: server('server', 'Onboarding Question Added'),
  [A.OnboardingPromptUpdate]: server('server', 'Onboarding Question Changed'),
  [A.OnboardingPromptDelete]: server('server', 'Onboarding Question Deleted'),
  [A.AutoModerationRuleCreate]: server('server', 'AutoMod Rule Created'),
  [A.AutoModerationRuleUpdate]: server('server', 'AutoMod Rule Changed'),
  [A.AutoModerationRuleDelete]: server('server', 'AutoMod Rule Deleted', '', 'warning'),
  [A.ApplicationCommandPermissionUpdate]: server('apps', 'Command Permissions Changed'),
  [A.BotAdd]: { tab: 'server', key: 'apps', title: 'Bot Added', about: 'member', level: 'warning' },
  [A.IntegrationCreate]: server('apps', 'Integration Added', '', 'warning'),
  [A.IntegrationDelete]: server('apps', 'Integration Removed'),
  [A.WebhookCreate]: server('apps', 'Webhook Created', '', 'warning'),
  [A.WebhookUpdate]: server('apps', 'Webhook Changed'),
  [A.WebhookDelete]: server('apps', 'Webhook Deleted'),
  [A.EmojiCreate]: server('emoji', 'Emoji Added'),
  [A.EmojiUpdate]: server('emoji', 'Emoji Changed'),
  [A.EmojiDelete]: server('emoji', 'Emoji Deleted'),
  [A.StickerCreate]: server('emoji', 'Sticker Added'),
  [A.StickerUpdate]: server('emoji', 'Sticker Changed'),
  [A.StickerDelete]: server('emoji', 'Sticker Deleted'),
  [A.SoundboardSoundCreate]: server('emoji', 'Sound Added'),
  [A.SoundboardSoundUpdate]: server('emoji', 'Sound Changed'),
  [A.SoundboardSoundDelete]: server('emoji', 'Sound Deleted'),
  [A.InviteCreate]: server('invites', 'Invite Created'),
  [A.InviteDelete]: server('invites', 'Invite Deleted'),
  [A.ThreadCreate]: server('threads', 'Thread Created'),
  [A.ThreadUpdate]: server('threads', 'Thread Changed'),
  [A.ThreadDelete]: server('threads', 'Thread Deleted'),
  [A.GuildScheduledEventCreate]: server('events', 'Event Created'),
  [A.GuildScheduledEventUpdate]: server('events', 'Event Changed'),
  [A.GuildScheduledEventDelete]: server('events', 'Event Deleted'),
};

/** Discord's names for settings that don't explain themselves. The others are only spelled out. */
const LABELS: Record<string, string> = {
  nsfw: 'Age-Restricted',
  rate_limit_per_user: 'Slowmode Seconds',
  default_auto_archive_duration: 'Archive Threads After Minutes',
  parent_id: 'Category',
  hoist: 'Shown Separately',
  mentionable: 'Anyone Can Mention It',
  icon_hash: 'Icon',
  avatar_hash: 'Picture',
  splash_hash: 'Invite Background',
  banner_hash: 'Banner',
  owner_id: 'Owner',
  vanity_url_code: 'Custom Invite Link',
  mfa_level: 'Moderators Need Two-Factor Login',
  explicit_content_filter: 'Explicit Image Filter',
  code: 'Invite',
  max_uses: 'Most Uses',
  max_age: 'Lasts Seconds',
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

const MINUTE = 60_000;

/** The entry for our log, and the setting it belongs to. Null for what nobody asked about. `who` is an id. */
export function describe(audit: GuildAuditLogsEntry, guild: Guild): (Kind & { entry: Entry & { who: string | null } }) | null {
  const { action, reason, executorId, targetId } = audit;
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
      kind = left > 0 ? moderation('timeouts', 'Timed Out', 'warning') : moderation('timeouts', 'Time Out Ended Early');
      // Discord counts from a moment ago, which would turn an hour into 59 minutes.
      if (left > 0) lines.push(`For ${inWords(left + MINUTE)}`);
    } else if (nick) {
      kind = { tab: 'members', key: 'nicknames', title: 'Nickname Changed', about: 'member' };
      lines.push(`${nick.old ?? 'None'} → ${nick.new ?? 'None'}`);
    } else if (mute || deaf) {
      const { new: isOn } = (mute ?? deaf)!;
      kind = moderation('voiceModeration', `${isOn ? '' : 'No Longer '}${mute ? 'Muted' : 'Deafened'} In Voice`);
    }
    level = kind?.level;
  }
  if (!kind) return null;

  if (action === A.MemberRoleUpdate) {
    const roles = (key: string) => ((changes.find((c) => c.key === key)?.new as { id: string; name: string }[]) ?? []);
    const [added, removed] = [roles('$add'), roles('$remove')];
    const names = (them: { name: string }[]) => them.map((r) => `@${r.name}`).join(', ');
    if (added.length) lines.push(`Added ${names(added)}`);
    if (removed.length) lines.push(`Removed ${names(removed)}`);
    if (added.some(({ id }) => hasPowers(guild.roles.cache.get(id)?.permissions.bitfield ?? 0n))) level = 'warning';
  } else if (action === A.MemberPrune) {
    lines.push(`${extra.removed} members who were inactive for ${extra.days} days`);
  } else if (action === A.MemberMove || action === A.MemberDisconnect) {
    lines.push(`${extra.count} ${extra.count === 1 ? 'member' : 'members'}`);
    channelId = extra.channel?.id;
  } else if (action === A.MessagePin || action === A.MessageUnpin) {
    channelId = extra.channel.id;
    if (targetId) lines.push(`Written by <@${targetId}>`);
  } else if (extra?.autoModerationRuleName) {
    lines.push(`Rule: ${extra.autoModerationRuleName}`);
    channelId = extra.channel?.id;
  } else if (kind.tab === 'server' && kind.key !== 'permissions' && !kind.about) {
    const isNew = /(Created|Added)$/.test(kind.title);
    const renamed = changes.find((c) => c.key === 'name');
    const name = (renamed?.new ?? renamed?.old ?? (audit.target as any)?.name) as string | undefined;
    const isGone = /(Deleted|Removed|Ended)$/.test(kind.title);
    if (name && action !== A.GuildUpdate) lines.push(`${kind.icon}${name}`);
    const details = isGone && action !== A.InviteDelete ? [] : changesIn(changes, isNew || isGone);
    lines.push(...details);
    if (kind.key === 'roles' && !isGone) {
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
    if (action === A.ChannelOverwriteDelete) lines.push('Back to what the server allows');
    else lines.push(...between('Allowed', changes, 'allow', 'allow_new').lines, ...between('Denied', changes, 'deny', 'deny_new').lines);
  }
  const isAbout = kind.about === 'member';
  if (isAbout && executorId && executorId !== targetId && !extra?.autoModerationRuleName) lines.push(`By <@${executorId}>`);
  if (reason) lines.push(`Reason: ${reason}`);
  return { ...kind, entry: { title: kind.title, level, action: lines.join('\n'), who: isAbout ? targetId : executorId, channelId } };
}
