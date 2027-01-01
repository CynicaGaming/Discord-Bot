// Posts what someone wrote on the website or with a command under their name and picture. Here and not in a module, because more than one does it.
import { PermissionFlagsBits, type GuildMember, type Message, type TextChannel, type Webhook, type WebhookMessageCreateOptions, type WebhookMessageEditOptions } from 'discord.js';
import { FormError } from './form.ts';

const hooks = new Map<string, Promise<Webhook>>();
function hookOf(channel: TextChannel) {
  const known = hooks.get(channel.id);
  if (known) return known;
  const me = channel.client.user.id;
  const found = channel.fetchWebhooks().then((all) => all.find((hook) => hook.owner?.id === me && !!hook.token) ?? channel.createWebhook({ name: 'Posts by Members' }));
  hooks.set(channel.id, found);
  found.catch(() => hooks.delete(channel.id));
  return found;
}
/** Its webhook goes with the channel. */
export const forgetHook = (channelId: string) => void hooks.delete(channelId);

export function requireHook(channel: TextChannel) {
  if (!channel.permissionsFor(channel.guild.members.me!)?.has(PermissionFlagsBits.ManageWebhooks)) throw new FormError('The bot needs the **Manage Webhooks** permission to post replies and notes. Contact an administrator.', 'Bot Permission Missing');
}

/** Works with the channel's webhook, and with a new one if someone deleted it in the channel's settings. */
function withHook<T>(channel: TextChannel, work: (hook: Webhook) => Promise<T>) {
  const run = async () => work(await hookOf(channel));
  return run().catch((error) => {
    if (error?.code !== 10015) throw error;
    hooks.delete(channel.id);
    return run();
  });
}

export const sendAs = (member: GuildMember, channel: TextChannel, message: WebhookMessageCreateOptions): Promise<Message> =>
  withHook(channel, (hook) => hook.send({
    ...message,
    // Discord refuses names with these in them.
    username: /discord|clyde/i.test(member.displayName) ? 'Administrator' : member.displayName.slice(0, 80),
    avatarURL: member.displayAvatarURL({ extension: 'png', size: 256 }),
  }));

/** Only the webhook that posted a message can edit it. If that one is gone, Discord doesn't know the message: code 10008. */
export const editAs = (channel: TextChannel, id: string, message: WebhookMessageEditOptions) => withHook(channel, (hook) => hook.editMessage(id, message));
/** Goes without Manage Messages. */
export const deleteAs = (channel: TextChannel, id: string) => withHook(channel, (hook) => hook.deleteMessage(id));
