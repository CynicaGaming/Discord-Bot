import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from 'discord.js';
import { notice } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { isStaff } from '../../core/staff.ts';
import { inTurn } from '../../core/turns.ts';
import { channelOf, close, isIn, kindOf, limitOf, note, overwrites, panel, peopleIn, refresh, type Desk } from './channel.ts';
import { voices, type Choices, type Voice } from './data.ts';
import { ACCESS, type Access } from './settings.ts';

/** Discord's own limits: a menu of 25, and 100 entries in a channel's permissions. */
const MOST_PICKED = 25;
const MOST_PERMISSIONS = 100;
const RENAMES = 2;
const RENAME_WINDOW = 10 * 60_000;

/** When channels were renamed lately. */
const renamed = new Map<string, number[]>();

function requireOwner({ store }: Desk, voice: Voice, member: GuildMember) {
  if (member.id !== voice.owner_id && !isStaff(store, member)) throw new FormError(`This channel belongs to <@${voice.owner_id}>. Only they can change it.`, 'Not Your Channel');
}

const form = (id: string, title: string, label: string, hint: string, value: string, maxLength: number) =>
  new ModalBuilder()
    .setCustomId(id)
    .setTitle(title)
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(label)
        .setDescription(hint)
        .setTextInputComponent(new TextInputBuilder().setCustomId('value').setStyle(TextInputStyle.Short).setMaxLength(maxLength).setValue(value)),
    );

/** Handles the channel's buttons and menus, and the forms and menus those open. */
export async function control(desk: Desk, interaction: MessageComponentInteraction | ModalSubmitInteraction, action: string, channelId: string) {
  const { settings, store, guild } = desk;
  if (!interaction.inCachedGuild()) throw new FormError('Use this in the server instead of a private message.', 'Server Only');
  const { member } = interaction;
  const find = () => {
    const voice = voices(desk.store).get(channelId);
    const channel = channelOf(guild, channelId);
    if (voice?.guild_id !== guild.id || !channel) throw new FormError('This channel was deleted.', 'No Longer Available');
    return { voice, channel };
  };
  const { voice, channel } = find();
  const { text } = voice.choices;
  const id = (next: string) => `tempvoice:${next}:${channelId}`;

  if (action !== 'claim') {
    try {
      requireOwner(desk, voice, member);
    } catch (error) {
      // Their menu would stay on what they picked.
      if (action === 'access') void refresh(desk, channelId);
      throw error;
    }
  }
  const needs = { rename: settings.rename, named: settings.rename, limit: settings.resize, limited: settings.resize, kick: settings.kick, kicked: settings.kick, transfer: true, given: true, claim: true, delete: true, deleted: true }[action] ?? settings.guard;
  const isOther = (text ? ['limit', 'limited', 'kick', 'kicked', 'claim'] : ['delete', 'deleted']).includes(action);
  if (!needs || isOther) throw new FormError('This option is turned off in this server.', 'Turned Off');

  if (interaction.isButton()) {
    const { invited, removed } = voice.choices;
    const people = (next: string, placeholder: string, picked: string[]) =>
      new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder().setCustomId(id(next)).setPlaceholder(placeholder).setMinValues(0).setMaxValues(MOST_PICKED).setDefaultUsers(picked.slice(0, MOST_PICKED)),
      );
    switch (action) {
      case 'rename':
        return interaction.showModal(form(id('named'), 'Rename Channel', 'Name', 'Discord allows two renames every ten minutes.', channel.name, 100));
      case 'limit':
        return interaction.showModal(form(id('limited'), 'Member Limit', 'Maximum Members', 'From 1 to 99, or 0 for no limit.', String(limitOf(channel)), 2));
      case 'invite':
        return interaction.reply({
          ...notice(store, guild.id, `Select who can always see this channel and ${text ? 'write' : 'join'}. Deselect a member to remove them.`, { title: 'Invite Members' }),
          components: [people('invited', 'Select People to Invite', invited)],
          flags: MessageFlags.Ephemeral,
        });
      case 'kick': {
        const others = guild.voiceStates.cache.filter((v) => v.channelId === channelId && v.member && v.id !== voice.owner_id && !isStaff(store, v.member)).first(MOST_PICKED);
        if (!others.length) throw new FormError('Nobody in this channel can be kicked.', 'Nobody to Kick');
        const menu = new StringSelectMenuBuilder().setCustomId(id('kicked')).setPlaceholder('Select People to Kick').setMaxValues(others.length).addOptions(others.map((v) => ({ label: v.member!.displayName, value: v.id })));
        return interaction.reply({
          ...notice(store, guild.id, `Select who to kick. They can rejoin${settings.guard ? ' unless blocked' : ''}.`, { title: 'Kick Members' }),
          components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
          flags: MessageFlags.Ephemeral,
        });
      }
      case 'remove':
        return interaction.reply({
          ...notice(store, guild.id, `Select who can't ${text ? 'see' : 'join'} this channel. Deselect a member to unblock them.`, { title: 'Block Members' }),
          components: [people('removed', 'Select People to Block', removed)],
          flags: MessageFlags.Ephemeral,
        });
      case 'delete': {
        const button = new ButtonBuilder().setCustomId(id('deleted')).setLabel('Delete Channel').setStyle(ButtonStyle.Danger);
        return interaction.reply({ ...notice(store, guild.id, 'This deletes the channel and all of its messages.', { title: 'Delete This Channel?' }), components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)], flags: MessageFlags.Ephemeral });
      }
      case 'transfer': {
        if (text) {
          const menu = new UserSelectMenuBuilder().setCustomId(id('given')).setPlaceholder('Select the New Owner');
          return interaction.reply({ ...notice(store, guild.id, 'Select a new owner for this channel.', { title: 'Transfer Channel' }), components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu)], flags: MessageFlags.Ephemeral });
        }
        const others = [...peopleIn(guild, channelId).values()].filter((v) => v.id !== voice.owner_id && v.member).slice(0, MOST_PICKED);
        if (!others.length) throw new FormError('The new owner has to be in the channel, and nobody else is.', 'Nobody to Select');
        const menu = new StringSelectMenuBuilder().setCustomId(id('given')).setPlaceholder('Select the New Owner').addOptions(others.map((v) => ({ label: v.member!.displayName, value: v.id })));
        return interaction.reply({ ...notice(store, guild.id, 'Select a new owner for this channel.', { title: 'Transfer Channel' }), components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], flags: MessageFlags.Ephemeral });
      }
    }
  }

  await interaction.deferUpdate();
  if (action === 'deleted') return close(desk, channelId, member);
  // Anew, and one after another: the channel may have changed while the form was open.
  return inTurn(channelId, async () => {
    const { voice, channel } = find();
    if (action !== 'claim') requireOwner(desk, voice, member);
    const save = (changes: Partial<Choices>) => voices(desk.store).choose(voice, changes);
    /** Puts the new permissions in place, then saves them. */
    const permit = async (changes: Partial<Choices>, ownerId = voice.owner_id) => {
      const list = overwrites(desk, { ...voice, owner_id: ownerId, choices: { ...voice.choices, ...changes } });
      if (list.length > MOST_PERMISSIONS) throw new FormError("This channel has reached Discord's limit for individual permissions. Remove someone first.", 'Limit Reached');
      await channel.permissionOverwrites.set(list);
    };
    /** Shows the change in the controls that were used, and in the posted ones if those are others. */
    const show = async () => {
      if (interaction.message?.id !== voice.panel_id) await refresh(desk, channelId);
      await interaction.editReply(panel(desk, voices(desk.store).get(channelId)!, limitOf(channel)));
    };
    const answer = async (title: string, content: string) => void (await interaction.editReply(success(title, content)));

    if (interaction.isModalSubmit()) {
      const value = interaction.fields.getTextInputValue('value').trim();
      if (action === 'named') {
        const old = channel.name;
        if (!value) throw new FormError('Enter a name for the channel.', 'Check Your Entry');
        if (value === old) return;
        const now = Date.now();
        const lately = (renamed.get(channelId) ?? []).filter((at) => now - at < RENAME_WINDOW);
        if (lately.length >= RENAMES) throw new FormError(`Discord allows two renames every ten minutes. You can rename this channel again <t:${Math.ceil((lately[0] + RENAME_WINDOW) / 1000)}:R>.`, 'Try Again Later');
        renamed.set(channelId, [...lately, now]);
        setTimeout(() => (renamed.get(channelId)?.at(-1) === now ? renamed.delete(channelId) : null), RENAME_WINDOW).unref();
        await channel.setName(value);
        note(desk, `${kindOf(voice)} Channel Renamed`, member, channelId, `It was ${old}`);
      } else if ('setUserLimit' in channel) {
        if (!/^\d{1,2}$/.test(value)) throw new FormError('Enter a number from 1 to 99, or 0 for no limit.', 'Check Your Entry');
        const limit = Number(value);
        await channel.setUserLimit(limit);
        note(desk, 'Member Limit Changed', member, channelId, limit ? String(limit) : 'None');
      }
      return show();
    }

    if (action === 'access' && interaction.isStringSelectMenu()) {
      const access = interaction.values[0] as Access;
      const picked = ACCESS.find((a) => a.value === access);
      if (!picked) return;
      await permit({ access });
      save({ access });
      note(desk, `${kindOf(voice)} Channel Access Changed`, member, channelId, picked.label);
      return show();
    }

    /** Out of the channel, if they are in it. Returns who was. */
    const kick = async (ids: string[]) => {
      const here = ids.filter((id) => isIn(guild, id, channelId));
      for (const id of here) await guild.voiceStates.cache.get(id)!.disconnect('Kicked by the channel owner');
      return here;
    };
    if (action === 'kicked' && interaction.isStringSelectMenu()) {
      // They may have become staff or the owner while the menu was open.
      const kicked = await kick(interaction.values.filter((id) => {
        const target = guild.members.cache.get(id);
        return target && id !== voice.owner_id && !isStaff(store, target);
      }));
      if (!kicked.length) throw new FormError('This member left the channel.', 'Member Not Found');
      const names = kicked.map((id) => `<@${id}>`).join(', ');
      note(desk, 'Kicked From Voice Channel', member, channelId, names);
      return answer(kicked.length === 1 ? 'Member Kicked' : 'Members Kicked', `${names} left the channel.`);
    }

    if (interaction.isUserSelectMenu() && action !== 'given') {
      const ids = interaction.values.filter((id) => id !== voice.owner_id && id !== guild.client.user.id);
      const isInvite = action === 'invited';
      if (!isInvite) {
        const staff = interaction.members.find((m) => ids.includes(m.id) && isStaff(store, m));
        if (staff) throw new FormError(`${staff.displayName} is an administrator and can't be blocked.`, "Can't Do That");
      }
      const { invited, removed } = voice.choices;
      const added = ids.filter((id) => !(isInvite ? invited : removed).includes(id));
      // Nobody can be on both lists.
      const other = (list: string[]) => list.filter((id) => !ids.includes(id));
      const changes = isInvite ? { invited: ids, removed: other(removed) } : { invited: other(invited), removed: ids };
      await permit(changes);
      save(changes);
      const names = added.map((id) => `<@${id}>`).join(', ');
      if (isInvite) {
        if (!added.length) return answer('Changes Saved', `The list of ${isInvite ? 'invited' : 'blocked'} members was updated.`);
        note(desk, `Invited to ${kindOf(voice)} Channel`, member, channelId, names);
        await channel.send({ content: `${names}, <@${member.id}> invited you to this channel.`, allowedMentions: { users: added } });
        return answer(added.length === 1 ? 'Member Invited' : 'Members Invited', `${names} can now ${text ? 'write' : 'join'}.`);
      }
      // Without the permission to kick, whoever is here can stay until they leave.
      if (settings.kick) await kick(ids);
      if (!added.length) return answer('Changes Saved', `The list of ${isInvite ? 'invited' : 'blocked'} members was updated.`);
      note(desk, `Blocked From ${kindOf(voice)} Channel`, member, channelId, names);
      return answer(added.length === 1 ? 'Member Blocked' : 'Members Blocked', `${names} can no longer ${text ? 'see this channel' : 'join'}.`);
    }

    // What is left is a new owner, by claim or as a gift.
    const newOwner = action === 'claim' ? member.id : interaction.isStringSelectMenu() || interaction.isUserSelectMenu() ? interaction.values[0] : '';
    if (action === 'claim' && isIn(guild, voice.owner_id, channelId)) throw new FormError(`<@${voice.owner_id}> is still in this channel. You can claim it after they leave.`, 'Channel Already Owned');
    if (text) {
      const target = interaction.isUserSelectMenu() ? interaction.members.get(newOwner) : undefined;
      if (!target || target.user.bot) throw new FormError('Select someone who is a member of the server.', 'Member Not Found');
    } else if (!peopleIn(guild, channelId).has(newOwner)) throw new FormError(action === 'claim' ? 'Join this channel first, then claim it.' : 'This member left the channel.', 'Not in the Channel');
    if (newOwner !== voice.owner_id) {
      const { invited, removed } = voice.choices;
      // The one before can come back, even if the channel is closed.
      const changes = { invited: [...invited.filter((id) => id !== newOwner), voice.owner_id], removed: removed.filter((id) => id !== newOwner) };
      await permit(changes, newOwner);
      voices(desk.store).setOwner(channelId, newOwner, { ...voice.choices, ...changes });
      note(desk, `${kindOf(voice)} Channel Owner Changed`, member, channelId, `From <@${voice.owner_id}> to <@${newOwner}>`);
    }
    if (action === 'claim') return show();
    await refresh(desk, channelId);
    return answer('Owner Changed', `This channel now belongs to <@${newOwner}>.`);
  });
}

/** /channel: the controls, for whoever can't find them in the chat. */
export async function command(desk: Desk, interaction: ChatInputCommandInteraction<'cached'>) {
  const { member } = interaction;
  const data = voices(desk.store);
  const voice = data.get(member.voice.channelId ?? '') ?? data.get(interaction.channelId);
  const channel = channelOf(desk.guild, voice?.channel_id);
  if (!voice || !channel) throw new FormError('Join or create a temporary channel first.', 'No Channel Found');
  if (voice.choices.text || isIn(desk.guild, voice.owner_id, voice.channel_id)) requireOwner(desk, voice, member);
  return interaction.reply({ ...panel(desk, voice, limitOf(channel)), flags: MessageFlags.Ephemeral });
}
