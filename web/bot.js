// How the bot will look in the open server: in its messages, the list of members and its profile.
import { server } from './data.js';
import { h } from './dom.js';
import { format, message } from './message.js';

/** values: the settings of Customize Bot while they are being changed. Returns what gives the preview its pictures: [{ label, element }]. */
export function botLook(values) {
  const { bot } = server;
  const picture = (key, usual) => (values[key] ? `/api/servers/${server.id}/modules/bot/images/${values[key]}` : usual);
  const name = () => h('span', { className: 'author' }, h('strong', {}), h('span', {}, 'APP'));
  const face = () => h('span', { className: 'bot-face' }, h('img', { alt: '' }));
  const banner = h('img', { alt: '' });
  const bio = h('div', { className: 'bot-bio' });
  const profile = h('div', { className: 'bot-profile' }, h('div', { className: 'bot-banner' }, banner), face(), h('div', { className: 'bot-about' }, name(), h('small', {}, bot.username), bio));
  const row = h('div', { className: 'bot-row' }, face(), name());
  // Pictures only change when there is a new one, so they don't blink with every letter.
  const show = (img, src) => ((img.hidden = !src), src && img.getAttribute('src') !== src && (img.src = src));
  return () => {
    for (const element of [profile, row]) {
      show(element.querySelector('.bot-face img'), picture('botAvatar', bot.avatar));
      element.querySelector('.author strong').textContent = values.botName.trim() || bot.name;
    }
    show(banner, picture('botBanner', bot.banner));
    const about = values.botBio.trim() || bot.bio;
    bio.hidden = !about;
    bio.replaceChildren(...format(about, {}));
    const sent = message({ content: `Hello, ${server.name}!`, as: { name: values.botName.trim() || bot.name, picture: picture('botAvatar', bot.avatar) } }, {});
    return [{ label: 'Message', element: sent }, { label: 'Member List', element: row }, { label: 'Profile', element: profile }];
  };
}
