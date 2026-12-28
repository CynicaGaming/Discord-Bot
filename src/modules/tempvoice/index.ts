import { GatewayIntentBits, SlashCommandBuilder, type VoiceState } from 'discord.js';
import { logFailure } from '../../core/log.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule } from '../../core/module.ts';
import { inTurn } from '../../core/turns.ts';
import { channelOf, close, forgetCreator, open, panel, publish, refresh, type Desk } from './channel.ts';
import { command, control } from './controls.ts';
import { tables, voices } from './data.ts';
import { settings, type VoiceSettings } from './settings.ts';

const NEEDED = ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'Connect', 'ManageChannels', 'ManageRoles', 'MoveMembers'] as const;

/** People a channel is being made for. */
const busy = new Set<string>();
/** When the next try is, for whoever just got a channel and for what didn't work. */
const notBefore = new Map<string, number>();
const PAUSE = 5000;
const AFTER_FAILURE = 5 * 60_000;

/** Someone is in a creator channel. */
async function arrived(desk: Desk, creatorId: string, { id, channelId, member: known }: VoiceState) {
  const { settings, guild } = desk;
  const creator = settings.creators.find((c) => c.id === creatorId);
  const home = channelOf(guild, channelId!);
  const key = `${guild.id} ${id}`;
  // The look around every few seconds comes back to whoever is too fast.
  if (!creator || !home || busy.has(key) || Date.now() < (notBefore.get(key) ?? 0)) return;
  busy.add(key);
  try {
    const member = known ?? (await guild.members.fetch(id));
    if (member.user.bot) return;
    const has = (ids: string[]) => ids.some((role) => member.roles.cache.has(role));
    // Otherwise they would wait here for a channel that never comes.
    if (has(settings.ignoredRoles) || (settings.allowedRoles.length && !has(settings.allowedRoles))) return void (await member.voice.disconnect());
    await open(desk, creator, home, member);
    notBefore.set(key, Date.now() + PAUSE);
  } catch (error: any) {
    // They left voice in the meantime.
    if (error?.code === 40032) return;
    notBefore.set(key, Date.now() + AFTER_FAILURE);
    logFailure(desk.store, guild, 'tempvoice', error, { who: id, channelId: home.id }, settings.log);
  } finally {
    busy.delete(key);
  }
}

/** Two at once would make two of each creator channel. */
const publishInTurn = (desk: Desk, enabled: boolean) =>
  inTurn(`tempvoice ${desk.guild.id}`, async () => (enabled ? lacking(desk.guild, [...NEEDED]) : undefined) ?? (await publish(desk, enabled)));

const module = defineModule({
  id: 'tempvoice',
  name: 'Temporary Voice Channels',
  description: 'Members get a voice channel of their own. It is deleted when everyone has left.',
  look: {
    hue: 205,
    icon: ['M2 10v3', 'M6 6v11', 'M10 3v18', 'M14 8v7', 'M18 5v13', 'M22 10v3'],
    sample: {
      embed: { title: 'Channel Controls', description: 'This channel belongs to <@0>. It is deleted when everyone has left.', color: 0xf2b84b, fields: [{ name: 'Who Can Join', value: 'Everyone' }, { name: 'Member Limit', value: 'None' }] },
      buttons: [{ label: 'Rename', style: 2 }, { label: 'Member Limit', style: 2 }, { label: 'Invite', style: 2 }, { label: 'Remove', style: 2 }],
    },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates],
  permissions: [...NEEDED],
  tables,
  settings,
  noTest: true,
  commands: [
    {
      data: new SlashCommandBuilder().setName('voice').setDescription('Manage your temporary voice channel').toJSON(),
      run: (interaction, context) => command({ ...context, guild: interaction.guild }, interaction),
    },
  ],

  saved: ({ settings, store, enabled }, guild) => publishInTurn({ settings, store, guild }, enabled),

  async messages({ settings, store }, { guild, id }, focus = 0) {
    const { access = 'open', limit = 0 } = settings.creators[focus] ?? settings.creators[0] ?? {};
    const voice = { channel_id: '0', owner_id: id, choices: { access: access as 'open', invited: [], removed: [] } };
    return [{ label: "In The Channel's Chat", channel: '', message: panel({ settings, store, guild }, voice, limit, true) }];
  },

  component: (interaction, desk, action, channelId) => control(desk, interaction, action, channelId),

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

    /** Staff can change a channel in Discord itself. Its owner's next one shouldn't bring back a name they had to change. */
    async channelUpdate({ settings, store }, before, channel) {
      if (!('userLimit' in before) || !('userLimit' in channel)) return;
      const voice = voices(store).get(channel.id);
      if (!voice) return;
      const changes = {
        ...(before.name !== channel.name && channel.name !== voice.choices.name && { name: channel.name }),
        ...(before.userLimit !== channel.userLimit && channel.userLimit !== voice.choices.limit && { limit: channel.userLimit }),
      };
      if (!Object.keys(changes).length) return;
      voices(store).choose(voice, changes, settings.remember);
      await refresh({ settings, store, guild: channel.guild }, channel.id);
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
        logFailure(store, desk.guild, 'tempvoice', error, { channelId: channel_id }, desk.settings.log);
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
          logFailure(store, guild, 'tempvoice', error, {}, desk.settings.log);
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
