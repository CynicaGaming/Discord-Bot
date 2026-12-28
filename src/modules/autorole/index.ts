import { GatewayIntentBits, type GuildMember } from 'discord.js';
import { FormError } from '../../core/form.ts';
import { log } from '../../core/log.ts';
import { defineModule, type Context, type Fields } from '../../core/module.ts';
import { roleProblem } from '../../core/roles.ts';
import { giveToExisting } from './existing.ts';
import { pending, tables } from './pending.ts';

const settings = {
  roles: { type: 'roles', give: true, label: 'Roles', help: 'Given to every person as they join.', tab: 'Members', section: 'Members' },
  giveMembers: {
    type: 'button',
    label: 'Members Who Are Already Here',
    help: 'Auto Roles only reaches people as they join. This gives the same roles to everyone who joined earlier.',
    button: 'Give To Existing Members',
    confirm: 'Give these roles to every member who is missing them? In a big server this takes a while, and there is no button to undo it.',
  },
  botRoles: { type: 'roles', give: true, label: 'Roles', help: 'Given to every bot as it is added.', tab: 'Bots', section: 'Bots' },
  giveBots: {
    type: 'button',
    label: 'Bots That Are Already Here',
    help: 'Gives the same roles to bots that were added earlier.',
    button: 'Give To Existing Bots',
    confirm: 'Give these roles to every bot that is missing them?',
  },
} as const satisfies Fields;

type Desk = Context<typeof settings>;

/** The roles a member should have and doesn't. */
function missing({ settings }: Desk, member: GuildMember) {
  const ids = member.user.bot ? settings.botRoles : settings.roles;
  // Checked again here: a role may have gained powers or been moved since it was picked.
  return ids.filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !roleProblem(role) && !member.roles.cache.has(id);
  });
}

async function giveRoles(desk: Desk, member: GuildMember) {
  const { settings, store } = desk;
  const roles = missing(desk, member);
  if (!roles.length) return;
  await member.roles.add(roles, 'Auto Roles');
  log(store, member.guild, 'autorole', { title: 'Roles Given', action: roles.map((id) => `<@&${id}>`).join(' '), who: member });
}

async function giveAll(desk: Desk, by: GuildMember, bots: boolean): Promise<string> {
  const { guild } = by;
  const { settings, store } = desk;
  if (!(bots ? settings.botRoles : settings.roles).length) throw new FormError('Pick at least one role first.');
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
  description: 'Gives roles to everyone who joins.',
  look: {
    hue: 155,
    icon: ['M2 21a8 8 0 0 1 13.292-6', 'M5 8a5 5 0 1 0 10 0a5 5 0 1 0 -10 0', 'M19 16v6', 'M22 19h-6'],
    sample: { embed: { title: 'Roles Given', description: '**Member** and **Game Nights** for <@0>', color: 0x8fdcb0 } },
  },
  intents: [GatewayIntentBits.GuildMembers],
  permissions: ['ManageRoles'],
  tables,
  settings,
  actions: {
    giveMembers: (desk, by) => giveAll(desk, by, false),
    giveBots: (desk, by) => giveAll(desk, by, true),
  },
  events: {
    async guildMemberAdd(desk, member) {
      // Any role lets a member skip the server's rules screen, so wait until they accept it.
      if (member.pending && !member.user.bot) return pending(desk.store).add(member.guild.id, member.id);
      await giveRoles(desk, member);
    },
    async guildMemberUpdate(desk, _before, member) {
      if (member.pending || !pending(desk.store).awaitsRules(member.guild.id, member.id)) return;
      pending(desk.store).remove(member.guild.id, member.id);
      await giveRoles(desk, member);
    },
    async guildMemberRemove({ store }, member) {
      pending(store).remove(member.guild.id, member.id);
    },
  },
});

export default module;
