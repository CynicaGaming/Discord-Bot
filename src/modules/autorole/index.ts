import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { hasInvite, inviteChanged, inviteLine, track, usedInvite, type Used } from '../../core/invites.ts';
import { log } from '../../core/log.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule, type Context, type Fields } from '../../core/module.ts';
import { givable } from '../../core/roles.ts';
import { giveToExisting } from './existing.ts';
import { pending, tables } from './pending.ts';

const settings = {
  roles: { type: 'roles', give: true, label: 'Roles', tab: 'Members', section: 'Members' },
  giveMembers: {
    type: 'button',
    label: 'Existing Members',
    help: 'Gives these roles to everyone who joined earlier.',
    button: 'Give to Existing Members',
    confirm: "Give these roles to every member who is missing them? This takes a while in large servers and can't be undone automatically.",
  },
  botRoles: { type: 'roles', give: true, label: 'Roles', tab: 'Bots', section: 'Bots' },
  giveBots: {
    type: 'button',
    label: 'Existing Bots',
    help: 'Gives these roles to bots added earlier.',
    button: 'Give to Existing Bots',
    confirm: 'Give these roles to every bot that is missing them?',
  },
  invites: {
    type: 'list',
    item: 'Invite',
    titleKey: 'link',
    label: 'Invites',
    help: 'Members also receive the roles of the invite they join with.',
    max: 50,
    tab: 'Invites',
    section: 'Invites',
    fields: {
      link: { type: 'text', label: 'Invite Link', help: "Such as discord.gg/abc123, or the server's custom link.", default: '', maxLength: 100 },
      roles: { type: 'roles', give: true, label: 'Roles' },
    },
  },
} as const satisfies Fields;

/** The code in a link, or null if it isn't one. */
export const codeOf = (link: string) => /^(?:(?:https?:\/\/)?(?:www\.)?(?:discord(?:app)?\.com\/invite|discord\.gg)\/)?([\w-]+)\/?(?:\?\S*)?$/i.exec(link.trim())?.[1] ?? null;

type Desk = Context<typeof settings>;

/** The roles a member should have and doesn't. code: the invite they came with. */
function missing({ settings }: Desk, member: GuildMember, code: string | null = null) {
  const invited = code ? settings.invites.filter(({ link }) => codeOf(link) === code).flatMap(({ roles }) => roles) : [];
  const ids = member.user.bot ? settings.botRoles : [...new Set([...settings.roles, ...invited])];
  return givable(member.guild, ids).filter((id) => !member.roles.cache.has(id));
}

async function giveRoles(desk: Desk, member: GuildMember, used: Used | null) {
  const { settings, store } = desk;
  const roles = missing(desk, member, used?.code);
  if (!roles.length) return;
  await member.roles.add(roles, 'Auto Roles');
  log(store, member.guild, 'autorole', { title: 'Roles Given', action: [roles.map((id) => `<@&${id}>`).join(' '), used?.code && inviteLine(used)].filter(Boolean).join('\n'), who: member });
}

async function giveAll(desk: Desk, by: GuildMember, bots: boolean): Promise<string> {
  const { guild } = by;
  const { settings, store } = desk;
  if (!(bots ? settings.botRoles : settings.roles).length) throw new FormError('Select at least one role first.');
  return giveToExisting({
    guild,
    by,
    bots,
    lacks: (member) => missing(desk, member).length > 0,
    give: (member) => member.roles.add(missing(desk, member), 'Auto Roles, for existing members'),
    goesOn: (): boolean => store.get(guild.id, module).enabled,
    wait: (member) => pending(store).add(guild.id, member.id),
    store,
  });
}

const module = defineModule({
  id: 'autorole',
  name: 'Auto Roles',
  description: 'Gives roles to new members and bots.',
  look: {
    hue: 155,
    icon: ['M2 21a8 8 0 0 1 13.292-6', 'M5 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0', 'M19 16v6', 'M22 19h-6'],
    sample: { embed: { title: 'Roles Given', description: '**Member** and **Game Nights** for <@0>', color: 0x8fdcb0 } },
  },
  // Moderation: the audit log, which says when invites are made and deleted.
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration],
  permissions: ['ManageRoles'],
  tables,
  settings,
  check({ invites }) {
    invites.forEach(({ link, roles }, i) => {
      if (!codeOf(link)) throw new FormError(`Invite ${i + 1}: Enter an invite link, such as discord.gg/abc123.`);
      if (!roles.length) throw new FormError(`Invite ${i + 1}: Select at least one role.`);
    });
  },
  async saved({ settings, enabled }, guild) {
    const isOn = enabled && settings.invites.length > 0;
    await track(guild, 'autorole', isOn, true);
    if (!isOn) return;
    const gone = settings.invites.map(({ link }) => codeOf(link)!).filter((code) => !hasInvite(guild, code));
    return lacking(guild, ['ManageRoles', 'ManageGuild', 'ViewAuditLog']) ?? (gone.length ? `Saved, but this server has no invite named ${gone.join(', ')}.` : undefined);
  },
  async tick(client, store) {
    for (const guild of client.guilds.cache.values()) {
      const { enabled, settings } = store.get(guild.id, module) as { enabled: boolean; settings: Desk['settings'] };
      if (guild.available) await track(guild, 'autorole', enabled && settings.invites.length > 0);
    }
  },
  actions: {
    giveMembers: (desk, by) => giveAll(desk, by, false),
    giveBots: (desk, by) => giveAll(desk, by, true),
  },
  events: {
    async guildMemberAdd(desk, member) {
      const { guild, user } = member;
      const used = desk.settings.invites.length ? await usedInvite(member) : null;
      if (desk.settings.invites.length && !user.bot && !used?.code) {
        log(desk.store, guild, 'autorole', { title: 'Invite Unknown', level: 'warning', action: 'No invite roles were given', who: member });
      }
      // Any role lets a member skip the server's rules screen, so wait until they accept it. Asked last, since they may have by now.
      if (member.pending && !user.bot) return pending(desk.store).add(guild.id, member.id, used?.code);
      await giveRoles(desk, member, used);
    },
    async guildMemberUpdate(desk, _before, member) {
      const waiting = pending(desk.store);
      if (member.pending || !waiting.awaitsRules(member.guild.id, member.id)) return;
      const code = waiting.invite(member.guild.id, member.id);
      waiting.remove(member.guild.id, member.id);
      await giveRoles(desk, member, code ? { code, by: null } : null);
    },
    async guildMemberRemove({ store }, member) {
      pending(store).remove(member.guild.id, member.id);
    },
    async guildAuditLogEntryCreate({ settings }, audit, guild) {
      if (settings.invites.length) await inviteChanged(audit, guild);
    },
  },
});

export default module;
