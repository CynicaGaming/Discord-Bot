import { GatewayIntentBits, type ButtonInteraction, type GuildMember, type StringSelectMenuInteraction } from 'discord.js';
import { colorOf, notice } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { FormError } from '../../core/form.ts';
import { defineModule } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { DAY, HOUR } from '../../core/time.ts';
import { claim, close, comment, isTold, rate, reasonForm, remove, reopen, requireCloser, requireStaff, staffReplied, unclaim } from './actions.ts';
import { gone, lookAfter, warningText } from './automation.ts';
import { channelOf, header, isStaff, names, syncAccess, typeOf, type Desk } from './channel.ts';
import { autocomplete, data, run } from './command.ts';
import { contents, contentTable } from './content.ts';
import { tables, tickets, type Ticket } from './data.ts';
import { awayText, continueForm, start, submitForm } from './open.ts';
import { answer, mayOpen, shared } from './page.ts';
import { panelMessage, publishPanels } from './panels.ts';
import { forgetHook } from '../../core/hook.ts';
import { allTypes, settings, upgrade, withStaff, type TicketSettings } from './settings.ts';

let lastLook = 0;
let lastPrune = 0;

const module = defineModule({
  id: 'tickets',
  name: 'Ticketing',
  description: 'Private channels between members and administrators.',
  look: {
    hue: 265,
    icon: ['M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z', 'M13 5v2', 'M13 17v2', 'M13 11v2'],
    sample: { embed: { title: 'Need Help?', description: 'Pick what it is about. Only you and the administrators can see the conversation.', color: 0xf2b84b }, buttons: [{ label: 'Support', style: 1 }, { label: 'Report a Member', style: 2 }] },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  permissions: [
    'ViewChannel',
    'SendMessages',
    'EmbedLinks',
    'AttachFiles',
    'ReadMessageHistory',
    'AddReactions',
    'ManageChannels',
    'ManageRoles',
    'CreatePublicThreads',
    'CreatePrivateThreads',
    'SendMessagesInThreads',
    'ManageWebhooks',
  ],
  tables: `${tables};${contentTable}`,
  settings,
  stays: true,
  commands: [{ data, run, autocomplete }],
  noTest: true,

  upgrade,
  page: {
    name: 'Tickets',
    mayOpen: ({ settings, store, guild }, member) => mayOpen({ settings: withStaff(settings, store, guild.id), store, guild }, member),
    answer: ({ settings, store, guild }, request) => answer({ settings: withStaff(settings, store, guild.id), store, guild }, request),
    shared: ({ settings, store, guild }, file, isFull) => shared({ settings: withStaff(settings, store, guild.id), store, guild }, file, isFull),
  },
  async staffChanged({ settings, store }, guild) {
    await syncAccess({ settings: withStaff(settings, store, guild.id), store, guild });
  },
  async saved({ settings: own, store, enabled }, guild) {
    const settings = withStaff(own, store, guild.id);
    if (enabled) void syncAccess({ settings, store, guild }).catch((error) => fail('tickets', `Couldn't update who sees tickets in ${guild.name}`, error));
    const problem = await publishPanels(settings, store, enabled, guild);
    if (problem || !enabled || !settings.transcripts || settings.transcriptChannel || settings.sendTranscript) return problem;
    return 'Saved, but no transcript channel is selected.';
  },

  async messages({ settings: own, store }, member, _focus, tab) {
    const settings = withStaff(own, store, member.guild.id);
    const soon = Date.now() + 9 * HOUR;
    if (tab === 'Support Hours') return settings.hoursOn ? [{ label: 'Outside These Hours', channel: '', message: notice(store, member.guild.id, awayText({ settings, store, guild: member.guild }, member, soon)) }] : [];
    const [example] = allTypes(settings);
    const panels = settings.panels.map((panel) => ({ label: `Panel: ${panel.title}`, channel: panel.channel ?? '', message: panelMessage(panel, colorOf(store, member.guild.id, panel.color)) }));
    if (!example) return panels;
    const ticket = {
      number: 1, type_id: example.id, type_name: example.name, opener_id: member.id, opener_name: member.user.displayName,
      priority: 'normal', status: 'open', claimed_by: null,
    } as Ticket;
    return [
      ...panels,
      { label: `New Ticket: ${example.name}`, channel: '', message: header(example, ticket) },
      { label: 'Opening Message', channel: '', message: notice(store, member.guild.id, fill(example.opening, names(member.guild, ticket))) },
      ...(settings.closeInactive ? [{ label: 'Warning', channel: '', message: notice(store, member.guild.id, warningText(settings, member.guild, ticket)) }] : []),
    ];
  },

  async component(interaction, { settings, store, guild }, action, id, extra) {
    const desk: Desk = { settings: withStaff(settings, store, guild.id), store, guild };
    const data = tickets(store);

    if (interaction.isModalSubmit() && action === 'form') return submitForm(desk, interaction, id);
    if (interaction.isButton() && action === 'next') return continueForm(desk, interaction, id);
    if (action === 'open' || action === 'pick') {
      const picked = interaction as ButtonInteraction | StringSelectMenuInteraction;
      const typeId = picked.isStringSelectMenu() ? picked.values[0] : id;
      try {
        return await start(desk, picked, typeId, picked.member as GuildMember);
      } finally {
        // A menu stays on the picked topic, which stops the member from picking it again. This resets it.
        if (picked.isStringSelectMenu()) void picked.message.edit({ components: picked.message.components }).catch(() => {});
      }
    }

    const ticket = data.get(guild.id, Number(id));
    // Private messages outlive a ticket, and another one may have its number by now. A minute: clocks differ.
    const isOlder = ticket && 'message' in interaction && interaction.message && interaction.message.createdTimestamp < ticket.opened_at - 60_000;
    if (!ticket || isOlder) throw new FormError('This ticket was deleted.', 'No Longer Available');
    // From a private message, so there is no server member to check. Both check who opened the ticket.
    if (interaction.isMessageComponent() && action === 'rate') return rate(desk, interaction, ticket, Number(extra));
    if (interaction.isModalSubmit() && action === 'comment') return comment(desk, interaction, ticket);

    const member = interaction.inCachedGuild() ? interaction.member : null;
    if (!member) throw new FormError('Use this in the server instead of a private message.', 'Server Only');
    if (interaction.isModalSubmit()) {
      const decision = { approved: 'approved', denyd: 'denied' }[action] as 'approved' | 'denied' | undefined;
      if (!decision && action !== 'closed') throw new FormError('This was removed from the settings. Contact an administrator if you need it.', 'No Longer Available');
      if (decision) requireStaff(desk, ticket, member);
      else requireCloser(desk, ticket, member);
      await interaction.deferUpdate();
      return close(desk, ticket, { by: member.id, reason: interaction.fields.getTextInputValue('reason').trim(), decision });
    }
    if (action === 'close') {
      requireCloser(desk, ticket, member);
      return interaction.showModal(reasonForm('close', ticket));
    }
    requireStaff(desk, ticket, member);
    if (action === 'approve' || action === 'deny') return interaction.showModal(reasonForm(action, ticket, isTold(typeOf(desk.settings, ticket), action === 'approve' ? 'approved' : 'denied')));
    await interaction.deferUpdate();
    if (action === 'claim') {
      if (ticket.claimed_by) throw new FormError(`<@${ticket.claimed_by}> already claimed this ticket.`, 'Already Claimed');
      return claim(desk, ticket, member.id);
    }
    if (action === 'unclaim') return unclaim(desk, ticket, member.id);
    if (action === 'reopen') return reopen(desk, ticket, member.id);
    if (action === 'delete') {
      if (ticket.status === 'open') throw new FormError('Close this ticket before you delete it.', 'Ticket Still Open');
      return remove(desk, ticket);
    }
  },

  events: {
    /** Keeps track of whose turn it is. */
    async messageCreate({ settings, store }, message) {
      if (message.author.bot || !message.inGuild()) return;
      const data = tickets(store);
      const ticket = data.inChannel(message.channelId);
      if (ticket?.status !== 'open') return;
      const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
      const now = message.createdTimestamp;
      if (member && member.id !== ticket.opener_id && isStaff(member, typeOf(withStaff(settings, store, message.guild.id), ticket))) staffReplied({ store }, ticket, now);
      else {
        data.forgetWarning(ticket);
        data.update(ticket, { waiting_since: ticket.waiting_since ?? now });
      }
    },
    async channelDelete({ store }, channel) {
      forgetHook(channel.id);
      const ticket = tickets(store).inChannel(channel.id);
      if (!ticket) return;
      if ('name' in channel && channel.name) tickets(store).saveChannelName(ticket, channel.name);
      gone(store, ticket);
    },
    async guildMemberRemove({ settings, store }, member) {
      const desk: Desk = { settings: withStaff(settings, store, member.guild.id), store, guild: member.guild };
      for (const ticket of tickets(store).open(member.guild.id)) {
        if (ticket.opener_id !== member.id) continue;
        if (settings.closeOnLeave) await close(desk, ticket, { by: member.client.user.id, reason: 'The member left the server' });
        else await channelOf(member.guild, ticket)?.send(notice(store, member.guild.id, `${member.user.displayName} has left the server.`, { title: 'Member Left' }));
      }
    },
  },

  async tick(client, store) {
    if (Date.now() - lastLook < 60_000) return;
    lastLook = Date.now();
    if (lastLook - lastPrune >= HOUR) {
      lastPrune = lastLook;
      const kept = contents(store);
      // Also where the module is off by now.
      for (const id of kept.guilds()) kept.prune(id, lastLook - (store.get(id, module).settings.contentDays as number) * DAY);
    }
    await lookAfter(client, store, (guildId) => {
      const { enabled, settings } = store.get(guildId, module);
      return enabled ? withStaff(settings as unknown as TicketSettings, store, guildId) : null;
    });
  },
});

export default module;
