import { ChannelType, EmbedBuilder, GatewayIntentBits, MessageFlags, SlashCommandBuilder, type MessageComponentInteraction, type ModalSubmitInteraction, type VoiceState } from 'discord.js';
import { colorOf } from '../../core/embed.ts';
import { FormError } from '../../core/form.ts';
import { logFailure } from '../../core/log.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { inTurn } from '../../core/turns.ts';
import { channelOf, close, createButton, forgetCreator, open, openText, panel, publish, refresh, type Desk } from './channel.ts';
import { command, control } from './controls.ts';
import { tables, voices } from './data.ts';
import { settings, type Creator, type VoiceSettings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'Connect', 'ManageChannels', 'ManageRoles', 'MoveMembers'] as const;

/** People a channel is being made for. */
const busy = new Set<string>();
/** When the next try is, for whoever just got a channel and for what didn't work. */
const notBefore = new Map<string, number>();
const PAUSE = 5000;
const AFTER_FAILURE = 5 * 60_000;

const isAllowed = ({ settings }: Desk, member: { roles: { cache: { has(id: string): boolean } } }) => {
  const has = (ids: string[]) => ids.some((role) => member.roles.cache.has(role));
  return !has(settings.ignoredRoles) && (!settings.allowedRoles.length || has(settings.allowedRoles));
};

/** Someone pressed the button in a creator channel for text. */
async function asked(desk: Desk, interaction: MessageComponentInteraction | ModalSubmitInteraction, creatorId: string) {
  if (!interaction.inCachedGuild()) return;
  const { member } = interaction;
  const creator = desk.settings.creators.find((c) => c.id === creatorId);
  const home = channelOf(desk.guild, interaction.channelId ?? '');
  if (!creator || home?.type !== ChannelType.GuildText) throw new FormError('This is no longer available.');
  if (!isAllowed(desk, member)) throw new FormError("You don't have permission to create a channel.");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  // Two quick presses make one channel.
  await interaction.editReply(await inTurn(`tempvoice ${desk.guild.id} ${member.id}`, () => openText(desk, creator, home, member)));
}

/** Someone is in a creator channel. */
async function arrived(desk: Desk, creatorId: string, { id, channelId, member: known }: VoiceState) {
  const { settings, guild } = desk;
  const creator = settings.creators.find((c) => c.id === creatorId);
  const home = channelOf(guild, channelId!);
  const key = `${guild.id} ${id}`;
  // The look around every few seconds comes back to whoever is too fast.
  if (!creator || home?.type !== ChannelType.GuildVoice || busy.has(key) || Date.now() < (notBefore.get(key) ?? 0)) return;
  busy.add(key);
  try {
    const member = known ?? (await guild.members.fetch(id));
    if (member.user.bot) return;
    // Otherwise they would wait here for a channel that never comes.
    if (!isAllowed(desk, member)) return void (await member.voice.disconnect());
    await open(desk, creator, home, member);
    notBefore.set(key, Date.now() + PAUSE);
  } catch (error: any) {
    // They left voice in the meantime.
    if (error?.code === 40032) return;
    notBefore.set(key, Date.now() + AFTER_FAILURE);
    logFailure(desk.store, guild, 'tempvoice', error, { who: id, channelId: home.id });
  } finally {
    busy.delete(key);
  }
}

/** Two at once would make two of each creator channel. */
const publishInTurn = (desk: Desk, enabled: boolean) =>
  inTurn(`tempvoice ${desk.guild.id}`, async () => (enabled ? lacking(desk.guild, [...NEEDED]) : undefined) ?? (await publish(desk, enabled)));

const module = defineModule({
  id: 'tempvoice',
  // Its name used to be Temporary Voice Channels.
  name: 'Temporary Channels',
  description: 'Gives members their own voice or text channels, deleted when no longer in use. Adds /channel.',
  look: {
    hue: 205,
    icon: ['M2 10v3', 'M6 6v11', 'M10 3v18', 'M14 8v7', 'M18 5v13', 'M22 10v3'],
    sample: {
      embed: { title: 'Channel Controls', description: 'This channel belongs to <@0>. It is deleted when everyone has left.', color: 0xf2b84b, fields: [{ name: 'Who Can Join', value: 'Everyone' }, { name: 'Member Limit', value: 'None' }] },
      buttons: [{ label: 'Invite', style: 2 }, { label: 'Kick', style: 2 }, { label: 'Block', style: 2 }, { label: 'Rename', style: 2 }],
    },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates],
  permissions: [...NEEDED],
  tables,
  settings,
  stays: true,
  noTest: true,
  commands: [
    {
      data: new SlashCommandBuilder().setName('channel').setDescription('Manage your temporary channel').toJSON(),
      run: (interaction, context) => command({ ...context, guild: interaction.guild }, interaction),
    },
  ],

  saved: ({ settings, store, enabled }, guild) => publishInTurn({ settings, store, guild }, enabled),

  async messages({ settings, store }, { guild, id }, focus = 0) {
    const creator = (settings.creators[focus] ?? settings.creators[0]) as Creator | undefined;
    const isText = creator?.kind === 'text';
    const voice = { channel_id: '0', owner_id: id, creator_id: creator?.id ?? '', choices: { access: (creator?.access ?? 'open') as 'open', invited: [], removed: [], ...(isText && { text: true as const }) } };
    const controls = { label: isText ? 'In the New Channel' : "In the Channel's Chat", channel: '', message: panel({ settings, store, guild }, voice, creator?.limit ?? 0, true) };
    if (!isText) return [controls];
    const embed = new EmbedBuilder().setDescription(creator.prompt || null).setColor(colorOf(store, guild.id));
    return [{ label: 'Creator Channel', channel: '', message: { embeds: [embed], components: [createButton(creator.id)] } }, controls];
  },

  component: (interaction, desk, action, id) => (action === 'create' ? asked(desk, interaction, id) : control(desk, interaction, action, id)),

  events: {
    async voiceStateUpdate({ settings, store }, before, now) {
      if (before.channelId === now.channelId) return;
      const { guild } = now;
      const desk = { settings, store, guild };
      const data = voices(store);
      const left = data.get(before.channelId ?? '');
      const joined = data.get(now.channelId ?? '');
      const creatorId = now.channelId && data.creatorAt(now.channelId);
      const lookAfter = async () => {
        if (left) await close(desk, left.channel_id);
        // The controls say whether the owner is there.
        for (const voice of [left, joined]) if (voice?.owner_id === now.id) await refresh(desk, voice.channel_id);
      };
      await Promise.all([lookAfter(), creatorId && arrived(desk, creatorId, now)]);
    },

    /** Staff can change the limit in Discord itself, and the controls show it. */
    async channelUpdate({ settings, store }, before, channel) {
      if ('userLimit' in before && 'userLimit' in channel && before.userLimit !== channel.userLimit) await refresh({ settings, store, guild: channel.guild }, channel.id);
    },

    async channelDelete({ settings, store }, channel) {
      if (channel.isDMBased()) return;
      voices(store).drop(channel.id);
      const creator_id = voices(store).creatorAt(channel.id);
      if (creator_id) forgetCreator({ settings, store, guild: channel.guild }, { creator_id, channel_id: channel.id });
    },
  },

  /** Finds what the events missed, such as people who came and went while the bot restarted. */
  async tick(client, store) {
    const now = Date.now();
    for (const [key, at] of notBefore) if (at <= now) notBefore.delete(key);
    const data = voices(store);
    const deskOf = (guildId: string) => {
      const guild = client.guilds.cache.get(guildId);
      // An outage hides the server for a while.
      return guild?.available ? { guild, store, settings: store.get(guildId, module).settings as unknown as VoiceSettings } : null;
    };
    for (const { guild_id, channel_id, created_at } of data.all()) {
      const desk = deskOf(guild_id);
      // A new one is empty until its owner has been moved there.
      if (!desk || now - created_at < 30_000 || notBefore.has(channel_id)) continue;
      if (!channelOf(desk.guild, channel_id)) data.drop(channel_id);
      // Also while the module is off, or its last channels would stay forever.
      else await close(desk, channel_id).catch((error) => {
        notBefore.set(channel_id, now + AFTER_FAILURE);
        logFailure(store, desk.guild, 'tempvoice', error, { channelId: channel_id });
      });
    }
    for (const guild of client.guilds.cache.values()) {
      const desk = store.get(guild.id, module).enabled && deskOf(guild.id);
      if (!desk) continue;
      const known = data.creators(guild.id);
      const gone = known.find((c) => !channelOf(guild, c.channel_id));
      // One at a time, because it changes the settings.
      if (gone) forgetCreator(desk, gone);
      // The bot may have been missing permissions when they were saved.
      else if (desk.settings.creators.some(({ id }) => !known.some((c) => c.creator_id === id)) && !notBefore.has(guild.id) && !lacking(guild, [...NEEDED])) {
        await publishInTurn(desk, true).catch((error) => {
          notBefore.set(guild.id, now + AFTER_FAILURE);
          logFailure(store, guild, 'tempvoice', error, {});
        });
      }
      if (!guild.voiceStates.cache.size) continue;
      const creators = new Map(known.map((c) => [c.channel_id, c.creator_id]));
      for (const state of guild.voiceStates.cache.values()) {
        const creatorId = creators.get(state.channelId ?? '');
        if (creatorId) await arrived(desk, creatorId, state);
      }
    }
  },
});

export default module;
