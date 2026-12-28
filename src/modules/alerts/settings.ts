import { messageFields } from '../../core/embed.ts';
import type { Fields, Item, Values } from '../../core/module.ts';
import { common } from '../../core/placeholders.ts';

const Server = common('server');
const streamer = { name: { label: 'Channel Name', help: 'Who is live.' }, link: { label: 'Link', help: 'Where to watch.' } };
const stream = { title: { label: 'Title', help: 'What they called the stream.' }, category: { label: 'Category', help: 'The game or topic, such as Minecraft or Just Chatting.' } };
const live = { Channel: streamer, Stream: stream, Server };
const upload = {
  Channel: { ...streamer, name: { label: 'Channel Name', help: 'Whose channel it is.' } },
  Video: { title: { label: 'Title', help: 'What the video or stream is called.' }, type: { label: 'Type', help: 'What it is: video, Short or live stream.' } },
  Server,
};
const pictures = { Pictures: { preview: { label: 'Preview', help: 'A picture of the stream or video.' }, avatar: { label: 'Profile Picture', help: "The channel's profile picture." } } };

const TEXTS = {
  twitch: '**{name}** is now live on Twitch in {category}.',
  kick: '**{name}** is now live on Kick in {category}.',
  youtube: '**{name}** has a new {type} on YouTube.',
};

/** One website's tab: its alerts, and the message they all use. */
function tab<const P extends keyof typeof TEXTS, const F extends Fields>(id: P, name: string, account: string, color: string, more: F) {
  const placeholders = id === 'youtube' ? upload : live;
  const alert = {
    enabled: { type: 'toggle', entry: true, label: 'Alert On', default: true },
    account: { type: 'text', label: `${name} Channel`, help: account, default: '', maxLength: 200 },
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
    ownText: { type: 'toggle', header: true, label: 'Different Message', section: 'Different Message', default: false },
    text: { type: 'text', label: 'Message', default: TEXTS[id], maxLength: 1500, multiline: true, placeholders, showIf: 'ownText' },
  } as const satisfies Fields;
  const message = messageFields(id, name, { text: TEXTS[id], title: '{title}', color, type: 'embed', image: '{preview}', thumbnail: '{avatar}', placeholders, pictures });
  const [first] = Object.keys(message) as (keyof typeof message)[];
  return {
    // More than anyone needs. It only keeps a mistake from filling the disk.
    [id]: { type: 'list', item: `${name} Alert`, titleKey: 'account', label: 'Alerts', tab: name, section: 'Alerts', max: 1000, fields: alert },
    ...message,
    [first]: { ...message[first], section: 'Message' },
  } as { [K in P]: { type: 'list'; item: string; titleKey: string; label: string; tab: string; max: number; fields: typeof alert } } & typeof message;
}

export const settings = {
  deleteEnded: { type: 'toggle', label: 'Delete Alert When Stream Ends', help: 'Happens ten minutes later, in case the stream comes back.', tab: 'General', section: 'General', default: false },
  ...tab('twitch', 'Twitch', 'Its name or link, such as twitch.tv/name.', '#9146ff', {}),
  ...tab('kick', 'Kick', 'Its name or link, such as kick.com/name.', '#53fc18', {}),
  ...tab('youtube', 'YouTube', 'Its handle or link, such as youtube.com/@name.', '#ff0000', {
    videos: { type: 'toggle', label: 'Videos', default: true },
    shorts: { type: 'toggle', label: 'Shorts', default: true },
    streams: { type: 'toggle', label: 'Live Streams', default: true },
  }),
} as const satisfies Fields;

export type AlertSettings = Values<typeof settings>;
/** Alerts for the other websites don't have the switches of YouTube's. */
export type Alert = Item<(typeof settings)['twitch']['fields']> & Partial<Item<(typeof settings)['youtube']['fields']>>;
