// Posts what someone wrote on the website or with a command under their name and picture.
import { PermissionFlagsBits, type GuildMember, type Message, type TextChannel, type Webhook, type WebhookMessageCreateOptions } from 'discord.js';
import { FormError } from '../../core/form.ts';

const hooks = new Map<string, Promise<Webhook>>();
function hookOf(channel: TextChannel) {
  const known = hooks.get(channel.id);
  if (known) return known;
  const me = channel.client.user.id;
  const found = channel.fetchWebhooks().then((all) => all.find((hook) => hook.owner?.id === me && !!hook.token) ?? channel.createWebhook({ name: 'Ticket Replies' }));
  hooks.set(channel.id, found);
  found.catch(() => hooks.delete(channel.id));
  return found;
}
/** Its webhook goes with the channel. */
export const forgetHook = (channelId: string) => void hooks.delete(channelId);

export function requireHook(channel: TextChannel) {
  if (!channel.permissionsFor(channel.guild.members.me!)?.has(PermissionFlagsBits.ManageWebhooks)) throw new FormError('The bot needs the **Manage Webhooks** permission to post replies and notes. Contact an administrator.', 'Bot Permission Missing');
}

export async function sendAs(member: GuildMember, channel: TextChannel, message: WebhookMessageCreateOptions): Promise<Message> {
  const send = async (): Promise<Message> => (await hookOf(channel)).send({
    ...message,
    // Discord refuses names with these in them.
    username: /discord|clyde/i.test(member.displayName) ? 'Administrator' : member.displayName.slice(0, 80),
    avatarURL: member.displayAvatarURL({ extension: 'png', size: 256 }),
  });
  return send().catch((error) => {
    // Someone deleted it in the channel's settings.
    if (error?.code !== 10015) throw error;
    hooks.delete(channel.id);
    return send();
  });
}
