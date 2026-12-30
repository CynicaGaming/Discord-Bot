import { messageFields } from '../../core/embed.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const Server = common('server');
const streamer = { name: { label: 'Channel Name', help: '' }, link: { label: 'Link', help: '' } };
const stream = { title: { label: 'Title', help: '' }, category: { label: 'Category', help: 'Such as Minecraft or Just Chatting.' } };
const live = { Channel: streamer, Stream: stream, Server };
const upload = {
  Channel: { ...streamer, name: { label: 'Channel Name', help: '' } },
  Video: { title: { label: 'Title', help: '' }, type: { label: 'Type', help: 'Video, Short or live stream.' } },
  Server,
};
const posted = (title: boolean) => ({
  Channel: { ...streamer, name: { label: title ? 'Feed Name' : 'Display Name', help: '' } },
  Post: { ...(title && { title: { label: 'Title', help: '' } }), text: { label: 'Text', help: 'Up to 1,000 characters.' } },
  Server,
});
const pictures = { Pictures: { preview: { label: 'Preview', help: 'Stream or video thumbnail.' }, avatar: { label: 'Profile Picture', help: '' } } };

const TEXTS = {
  twitch: '**{name}** is now live on Twitch in {category}.',
  kick: '**{name}** is now live on Kick in {category}.',
  youtube: '**{name}** has a new {type} on YouTube.',
  bluesky: '{text}',
  rss: '{text}',
};

/** One website's tab: its alerts, and the message they all use. */
function tab<const P extends keyof typeof TEXTS, const F extends Fields>(id: P, name: string, account: string, color: string, more: F) {
  const placeholders = { twitch: live, kick: live, youtube: upload, bluesky: posted(false), rss: posted(true) }[id];
  const alert = {
    enabled: { type: 'toggle', entry: true, label: 'Alert On', default: true },
    account: { type: 'text', label: id === 'rss' ? 'Feed Link' : id === 'bluesky' ? 'Bluesky Account' : `${name} Channel`, help: account, default: '', maxLength: 200 },
    channel: { type: 'channel', label: 'Discord Channel' },
    notify: {
      type: 'choice',
      label: 'Notify',
      default: 'nobody',
      options: [
        { value: 'nobody', label: 'Nobody' },
        { value: 'roles', label: 'Roles' },
        { value: 'here', label: 'Online Members' },
        { value: 'everyone', label: 'Everyone' },
      ],
    },
    roles: { type: 'roles', label: 'Roles', showIf: { field: 'notify', is: ['roles'] } },
    ...more,
    ownText: { type: 'toggle', header: true, label: 'Custom Message', help: 'Replaces the shared message for this alert.', section: 'Custom Message', default: false },
    text: { type: 'text', label: 'Message', default: TEXTS[id], maxLength: 1500, multiline: true, placeholders, showIf: 'ownText' },
  } as const satisfies Fields;
  const message = messageFields(id, name, { text: TEXTS[id], title: id === 'bluesky' ? '{name}' : '{title}', color, type: 'embed', image: '{preview}', thumbnail: '{avatar}', placeholders, pictures });
  const [first] = Object.keys(message) as (keyof typeof message)[];
  return {
    // More than anyone needs. It only keeps a mistake from filling the disk.
    [id]: { type: 'list', item: `${name} Alert`, titleKey: 'account', label: 'Alerts', tab: name, section: 'Alerts', max: 1000, fields: alert },
    ...message,
    [first]: { ...message[first], section: 'Message' },
  } as { [K in P]: { type: 'list'; item: string; titleKey: string; label: string; tab: string; max: number; fields: typeof alert } } & typeof message;
}

export const settings = {
  deleteEnded: { type: 'toggle', label: 'Delete Alert When Stream Ends', help: 'Waits ten minutes, in case the stream resumes.', tab: 'General', section: 'General', default: false },
  ...tab('twitch', 'Twitch', 'Name or link, such as twitch.tv/name.', '#9146ff', {}),
  ...tab('kick', 'Kick', 'Name or link, such as kick.com/name.', '#53fc18', {}),
  ...tab('youtube', 'YouTube', 'Handle or link, such as youtube.com/@name.', '#ff0000', {
    videos: { type: 'toggle', label: 'Videos', default: true },
    shorts: { type: 'toggle', label: 'Shorts', default: true },
    streams: { type: 'toggle', label: 'Live Streams', default: true },
  }),
  ...tab('bluesky', 'Bluesky', 'Handle or link, such as name.bsky.social.', '#0085ff', {}),
  ...tab('rss', 'RSS', 'For blogs, news and patch notes. Such as github.blog/feed.', '#f26522', {}),
} as const satisfies Fields;

export type AlertSettings = Values<typeof settings>;
/** Alerts for the other websites don't have the switches of YouTube's. */
export type Alert = Item<(typeof settings)['twitch']['fields']> & Partial<Item<(typeof settings)['youtube']['fields']>>;
