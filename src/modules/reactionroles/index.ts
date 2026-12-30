import {
  ActionRowBuilder,
  GatewayIntentBits,
  MessageFlags,
  StringSelectMenuBuilder,
  type GuildMember,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from 'discord.js';
import { log } from '../../core/log.ts';
import { FormError } from '../../core/form.ts';
import { failure, success } from '../../core/interactions.ts';
import { lacking } from '../../core/messages.ts';
import { defineModule, type Context } from '../../core/module.ts';
import { fail } from '../../core/output.ts';
import { places, tables } from './data.ts';
import { change, isPicked, NOTHING, refusal, set, STAYS, toggle } from './pick.ts';
import { build, nameOf, publish } from './publish.ts';
import { emojiKey, emojiOf } from '../../core/emoji.ts';
import { inTurn } from '../../core/turns.ts';
import { check, settings, styleOf, upgrade, type Post } from './settings.ts';

type Desk = Context<typeof settings>;

/** Writes down what a member picked, if anything changed, and passes it on. */
async function noted({ settings, store }: Desk, member: GuildMember, channelId: string, change: Promise<string> | string) {
  const said = await change;
  if (said !== NOTHING && said !== STAYS) log(store, member.guild, 'reactionroles', { title: 'Roles Picked', level: said.includes("couldn't") ? 'warning' : 'info', action: said, who: member, channelId });
  return said;
}

const told = (said: string, components?: ActionRowBuilder<StringSelectMenuBuilder>[]) =>
  said.includes("couldn't") ? failure('Not Everything Worked', said, components) : success(said === NOTHING ? 'Nothing Changed' : said === STAYS ? 'Role Kept' : 'Roles Updated', said, components);

const keyOf = ({ emoji }: MessageReaction | PartialMessageReaction) => emoji.id ?? emojiKey(emoji.name ?? '');

/** Reactions the bot is taking away itself. Discord reports those as if the member had. */
const ours = new Set<string>();
async function takeBack(reaction: MessageReaction | PartialMessageReaction, userId: string) {
  const id = `${reaction.message.id}:${userId}:${keyOf(reaction)}`;
  ours.add(id);
  setTimeout(() => ours.delete(id), 60_000).unref();
  await reaction.users.remove(userId).catch((error) => fail('reactionroles', `Couldn't take back a reaction in ${reaction.message.guild?.name}`, error));
}

/** The entry, choice and member behind a reaction, if it is one of ours. */
async function find({ settings, store }: Desk, reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) {
  const { message } = reaction;
  const { guild } = message;
  const id = guild && user.id !== guild.client.user.id && places(store).postAt(message.id);
  const post = id && settings.posts.find((p) => p.id === id);
  if (!post || styleOf(post) !== 'reactions') return null;
  const key = keyOf(reaction);
  const option = post.options.find((o) => emojiKey(emojiOf(guild, o.emoji) ?? '') === key);
  // Asked anew: what the bot remembers lags behind when someone clicks quickly. They may also have left.
  const member = option && (await guild.members.fetch({ user: user.id, force: true }).catch(() => null));
  return member && !member.user.bot ? { post, option, member } : null;
}

function menu(post: Post, member: GuildMember) {
  const { guild } = member;
  const select = new StringSelectMenuBuilder()
    .setCustomId(`reactionroles:set:${post.id}`)
    .setPlaceholder(post.multiple ? 'Select Your Roles' : 'Select a Role')
    .setMinValues(0)
    .setMaxValues(post.multiple ? post.options.length : 1);
  let picked = false;
  for (const o of post.options) {
    const emoji = o.emoji && emojiOf(guild, o.emoji);
    // Discord refuses more marked choices than can be picked.
    const mark: boolean = isPicked(o, member) && (post.multiple || !picked);
    picked ||= mark;
    select.addOptions({ label: nameOf(guild, o), value: o.id, default: mark, ...(emoji && { emoji }), ...(o.description && { description: o.description }) });
  }
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
}

export default defineModule({
  id: 'reactionroles',
  name: 'Reaction Roles',
  description: 'Lets members choose their own roles from a message.',
  look: {
    hue: 345,
    icon: ['M13.267 2.08a10 10 0 1 0 8.653 8.653', 'M15 10V9', 'M16 5h6', 'M16.472 15a6 6 0 0 1-8.943 0', 'M19 2v6', 'M9 10V9'],
    sample: { embed: { title: 'Select Your Roles', description: '🕹️ **Gamer** - Get pinged for game nights\n🎨 **Artist** - Share what you make', color: 0xf2b84b }, reactions: ['🕹️', '🎨'] },
  },
  intents: [GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessageReactions],
  permissions: ['ViewChannel', 'SendMessages', 'EmbedLinks', 'ReadMessageHistory', 'AddReactions', 'UseExternalEmojis', 'ManageMessages', 'ManageRoles'],
  tables,
  settings,
  stays: true,
  noTest: true,
  upgrade,
  check,

  async saved({ settings, store, enabled }, guild) {
    if (!enabled) return;
    const tidies = settings.posts.some((p) => p.enabled && styleOf(p) === 'reactions' && (!p.multiple || p.reset || settings.allowedRoles.length || settings.ignoredRoles.length));
    return (await publish(guild, settings.posts, store)) ?? lacking(guild, ['ManageRoles', ...(tidies ? (['ManageMessages'] as const) : [])]);
  },

  async messages({ settings, store }, { guild }, focus = 0) {
    const post = settings.posts[focus] ?? settings.posts[0];
    if (!post || post.source === 'existing') return [];
    const reactions = styleOf(post) === 'reactions' ? post.options.map((o) => emojiOf(guild, o.emoji)!) : [];
    return [{ label: post.name || 'Message', channel: '', message: build(store, guild, post), reactions }];
  },

  async component(interaction, { settings, store, guild }, action, postId, optionId) {
    const post = settings.posts.find((p) => p.id === postId);
    if (!post || !interaction.inCachedGuild()) throw new FormError('These roles were removed from the settings. Contact an administrator if you need one.', 'No Longer Available');
    const { member } = interaction;
    const note = (change: Promise<string> | string) => noted({ settings, store }, member, interaction.channelId!, change);
    const no = refusal(settings, post, member);
    if (no) throw new FormError(no, "Can't Change Roles");
    if (action === 'open' && interaction.isButton()) {
      return interaction.reply({ components: [menu(post, member)], flags: MessageFlags.Ephemeral });
    }
    if (action === 'set' && interaction.isStringSelectMenu()) {
      await interaction.deferUpdate();
      const content = await note(set(post, interaction.values, member));
      return interaction.editReply(told(content, [menu(post, await guild.members.fetch({ user: member.id, force: true }))]));
    }
    const option = post.options.find((o) => o.id === optionId);
    if (action !== 'pick' || !option) throw new FormError('This role was removed from the settings. Contact an administrator if you need it.', 'No Longer Available');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(told(await note(toggle(post, option, member))));
  },

  events: {
    messageReactionAdd: (desk, reaction, user) => inTurn(user.id, async () => {
      const found = await find(desk, reaction, user);
      if (!found) return;
      const { post, option, member } = found;
      if (refusal(desk.settings, post, member)) return takeBack(reaction, member.id);
      if (post.reset) {
        await takeBack(reaction, member.id);
        // With no reaction to take back, a second click does that.
        if (isPicked(option, member)) return noted(desk, member, reaction.message.channelId, toggle(post, option, member));
      }
      const others = post.multiple ? [] : post.options.filter((o) => o !== option);
      const before = others.filter((o) => isPicked(o, member)).map((o) => emojiKey(emojiOf(member.guild, o.emoji) ?? ''));
      await noted(desk, member, reaction.message.channelId, change(member, [option], others));
      if (post.reset || !before.length) return;
      // Their other reactions would say they still have those roles.
      const message = await reaction.message.fetch();
      for (const other of message.reactions.cache.values()) if (before.includes(keyOf(other))) await takeBack(other, member.id);
    }),
    messageReactionRemove: (desk, reaction, user) => inTurn(user.id, async () => {
      if (ours.delete(`${reaction.message.id}:${user.id}:${keyOf(reaction)}`)) return;
      const found = await find(desk, reaction, user);
      if (found && found.post.removable && !refusal(desk.settings, found.post, found.member)) await noted(desk, found.member, reaction.message.channelId, change(found.member, [], [found.option]));
    }),
  },
});
