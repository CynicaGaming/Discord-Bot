// How the bot will look in the open server, in the list of members and in its profile.
import { server, settingsPage } from './data.js';
import { h } from './dom.js';
import { format } from './message.js';

/** values: the dashboard's settings while they are being changed. */
export function botPreview(values) {
  const { bot } = server;
  const picture = (key, usual) => (values[key] ? `/api/servers/${server.id}/modules/${settingsPage.id}/images/${values[key]}` : usual);
  const name = () => h('span', { className: 'author' }, h('strong', {}), h('span', {}, 'APP'));
  const face = () => h('span', { className: 'bot-face' }, h('img', { alt: '' }));
  const banner = h('img', { alt: '' });
  const bio = h('div', { className: 'bot-bio' });
  const box = h('div', { className: 'bot-preview', role: 'group', 'aria-label': 'Preview' },
    h('span', { className: 'label' }, 'Member List'),
    h('div', { className: 'discord bot-row' }, face(), name()),
    h('span', { className: 'label' }, 'Profile'),
    h('div', { className: 'discord bot-profile' }, h('div', { className: 'bot-banner' }, banner), face(), h('div', { className: 'bot-about' }, name(), h('small', {}, bot.username), bio)));
  // Pictures only change when there is a new one, so they don't blink with every letter.
  const show = (img, src) => ((img.hidden = !src), src && img.getAttribute('src') !== src && (img.src = src));
  box.paint = () => {
    for (const img of box.querySelectorAll('.bot-face img')) show(img, picture('botAvatar', bot.avatar));
    show(banner, picture('botBanner', bot.banner));
    for (const e of box.querySelectorAll('.author strong')) e.textContent = values.botName.trim() || bot.name;
    const about = values.botBio.trim() || bot.bio;
    bio.hidden = !about;
    bio.replaceChildren(...format(about, {}));
  };
  box.paint();
  return box;
}
