import { randomInt } from 'node:crypto';
import {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type APIApplicationCommandBasicOption,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type MessageMentionOptions,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { harmless, isLink } from '../../core/fill.ts';
import { denied, FormError } from '../../core/form.ts';
import { failure, success } from '../../core/interactions.ts';
import { placeOf } from '../../core/messages.ts';
import { fail } from '../../core/output.ts';
import { givable, isAllowed } from '../../core/roles.ts';
import type { Store } from '../../core/store.ts';
import type { Command, CommandSettings, Input } from './settings.ts';
import { addMember, baseVariables, render, roleNamed, type Variables } from './variables.ts';

const TYPES = {
  text: ApplicationCommandOptionType.String,
  number: ApplicationCommandOptionType.Number,
  member: ApplicationCommandOptionType.User,
  role: ApplicationCommandOptionType.Role,
  channel: ApplicationCommandOptionType.Channel,
  choice: ApplicationCommandOptionType.String,
} as const;

const inputsOf = (command: Command): Input[] => (command.asks ? command.inputs : []);
const lines = (text: string) => [...new Set(text.split('\n').map((l) => l.trim().slice(0, 100)).filter(Boolean))].slice(0, 25);

/** The command as Discord wants it. */
export function register(command: Command): RESTPostAPIChatInputApplicationCommandsJSONBody {
  // Discord insists on required inputs first.
  const inputs = inputsOf(command).toSorted((a, b) => Number(b.required) - Number(a.required));
  return {
    name: command.name,
    description: command.description,
    options: inputs.map(
      (input) =>
        ({
          type: TYPES[input.kind as keyof typeof TYPES],
          name: input.name,
          description: input.description,
          required: input.required,
          ...(input.kind === 'choice' && { choices: lines(input.choices).map((c) => ({ name: c, value: c })) }),
          ...(input.kind === 'text' && { max_length: 1000 }),
        }) as APIApplicationCommandBasicOption,
    ),
  };
}

/** The reply, plus what it may ping: people, and any role or everyone that the admin wrote into it. */
export function reply(command: Command, variables: Variables, guild: Guild, template: string, store: Store) {
  const fill = (text: string, limit?: number) => render(text, variables, guild, limit);
  const link = (text: string) => {
    const url = fill(text, 1000);
    return isLink(url) ? url : null;
  };
  const embeds = [];
  if (command.embed) {
    const embed = new EmbedBuilder().setColor(colorOf(store, guild.id, command.embedColor));
    if (command.embedTitle) embed.setTitle(fill(command.embedTitle, 256));
    if (command.embedText) embed.setDescription(fill(command.embedText, 4000));
    if (command.embedFooter) embed.setFooter({ text: fill(command.embedFooter, 1000) });
    embed.setImage(link(command.embedImage)).setThumbnail(link(command.embedThumbnail));
    embeds.push(embed);
  }
  const buttons = (command.buttons ? command.links : []).map((b) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(b.label).setURL(b.url));
  return {
    content: fill(template),
    embeds,
    components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [],
    allowedMentions: pings(template, guild),
  };
}

/** Read from what the admin wrote, never from the filled text, where a member could have typed anything. */
function pings(template: string, guild: Guild): MessageMentionOptions {
  const roles = [...template.matchAll(/<@&(\d+)>|\{@([^{}]+)\}/g)].map((m) => m[1] ?? roleNamed(guild, m[2])?.id).filter((id) => id !== undefined);
  // A role called "hereabouts" must not count as @here.
  const withoutRoles = template.replace(/\{@[^{}]+\}/g, '');
  return { parse: /@(everyone|here)/.test(withoutRoles) ? ['users', 'everyone'] : ['users'], roles: [...new Set(roles)].slice(0, 100) };
}

export const templates = (command: Command) =>
  [command.message, ...(command.random ? command.replies.map((r) => r.message) : [])].filter(Boolean);

/** When each command may be used again. Forgotten at a restart, which only means one early use. */
const ready = new Map<string, number>();

function requireAllowed({ ignoredChannels, ignoredRoles }: CommandSettings, command: Command, member: GuildMember, channelId: string) {
  const isFree = member.permissions.has(PermissionFlagsBits.Administrator);
  const has = (id: string) => member.roles.cache.has(id);
  if (!isFree && ignoredRoles.some(has)) throw denied('use this command');
  if (!isFree && ignoredChannels.includes(channelId)) throw new FormError("You can't use this command in this channel.", 'Wrong Channel');
  if (command.limited && !isFree) {
    if (!isAllowed({ allowedRoles: command.allowedRoles, ignoredRoles: command.blockedRoles }, member)) {
      throw denied('use this command');
    }
    if (command.ignoredChannels.includes(channelId)) throw new FormError("You can't use this command in this channel.", 'Wrong Channel');
    if (command.channels.length && !command.channels.includes(channelId)) {
      throw new FormError(`Use this command in ${command.channels.map((id) => `<#${id}>`).join(' or ')}.`, 'Wrong Channel');
    }
  }
  if (!command.cools) return;
  const now = Date.now();
  for (const [key, at] of ready) if (at <= now) ready.delete(key);
  const key = `${command.id}:${command.cooldownFor === 'member' ? member.id : ''}`;
  const until = ready.get(key);
  if (until) throw new FormError(`You can use this command again <t:${Math.ceil(until / 1000)}:R>.`, 'Command on Cooldown');
  ready.set(key, now + command.cooldown * 1000);
}

export async function runCommand(interaction: ChatInputCommandInteraction<'cached'>, settings: CommandSettings, command: Command, store: Store) {
  const { member, guild, channel } = interaction;
  requireAllowed(settings, command, member, channel ? placeOf(channel) : interaction.channelId);

  const variables = baseVariables(member, interaction.channelId, store.facts(member));
  let entered: GuildMember | null = null;
  for (const input of inputsOf(command)) {
    if (input.kind === 'member') {
      const found = interaction.options.getMember(input.name);
      if (!found && interaction.options.getUser(input.name)) throw new FormError("This person isn't a member of the server.", 'Member Not Found');
      entered ??= found;
      addMember(variables, input.name, found, store.facts(found ?? member));
    } else if (input.kind === 'role') {
      // By name, so that entering a role can't ping it.
      variables.set(input.name, interaction.options.getRole(input.name)?.name ?? '');
    } else {
      // An optional input that was left out is empty, not a leftover {name}.
      const value = interaction.options.get(input.name)?.value;
      variables.set(input.name, value === undefined ? '' : input.kind === 'channel' ? `<#${value}>` : harmless(String(value)));
    }
  }

  const options = templates(command);
  const answer = reply(command, variables, guild, options.length ? options[randomInt(options.length)] : '', store);
  const flags = command.hidden ? MessageFlags.Ephemeral : undefined;
  // Discord wants an answer within 3 seconds, so the reply comes before the slower actions.
  if (answer.content || answer.embeds.length) await interaction.reply({ ...answer, flags });
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const problems: string[] = [];
  for (const action of command.acts ? command.actions : []) {
    try {
      const { message, channel, roles, target, kind } = action;
      const content = render(message, variables, guild);
      if (kind === 'post') {
        const to = guild.channels.cache.get(channel ?? '');
        if (!to?.isSendable()) throw new Error('No such channel');
        await to.send({ content, allowedMentions: pings(message, guild) });
      } else if (kind === 'dm') {
        await member.send(`${content.slice(0, 1800)}\n-# Sent from ${guild.name}`).catch(() => problems.push("Your private messages from this server are turned off."));
      } else {
        const who = target === 'member' ? entered : member;
        if (who) await changeRoles(who, roles, kind, `/${command.name} by ${member.user.username}`);
      }
    } catch (error) {
      fail('commands', `/${command.name} couldn't do everything in ${guild.name} (${action.kind})`, error);
      problems.push(action.kind === 'post' ? "The message couldn't be posted." : "Some roles couldn't be changed. Check the bot's permissions.");
    }
  }
  const result = [...new Set(problems)].join('\n');
  if (interaction.deferred) await interaction.editReply(result ? failure('Not Everything Worked', result) : success('Done'));
  else if (result) await interaction.followUp({ ...failure('Not Everything Worked', result), flags: MessageFlags.Ephemeral });
}

async function changeRoles(member: GuildMember, ids: string[], kind: string, reason: string) {
  const usable = givable(member.guild, ids);
  const has = (id: string) => member.roles.cache.has(id);
  const add = kind === 'remove' ? [] : usable.filter((id) => !has(id));
  const remove = kind === 'give' ? [] : usable.filter(has);
  if (add.length) await member.roles.add(add, reason);
  if (remove.length) await member.roles.remove(remove, reason);
  if (usable.length < ids.length) throw new Error("Some roles can't be assigned by the bot");
}
