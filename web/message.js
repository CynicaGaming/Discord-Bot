// Draws Discord messages for previews.

import { emojiIcon, h } from './lib.js';

/** Draws a message as Discord would. `names` maps ids of people, roles and channels to their names. */
export function drawMessage({ content, embed, image, buttons = [], reactions = [] }, names, botName) {
  const picture = image && h('img', { src: image, alt: 'Image card', className: 'card' });
  const box = embed && h('div', { className: 'embed' }, embed.author && h('div', { className: 'by' }, embed.author.icon_url && h('img', { src: embed.author.icon_url, alt: '' }), embed.author.name), embed.title && h('strong', {}, ...format(embed.title, names)), h('p', {}, ...format(embed.description ?? '', names)), drawFields(embed.fields, names), linked(embed.image), linked(embed.thumbnail, 'small'), picture, embed.footer && h('small', {}, embed.footer.text));
  if (box) box.style.borderColor = `#${embed.color.toString(16).padStart(6, '0')}`;
  return h(
    'div',
    { className: 'message' },
    h('span', { className: 'picture', 'aria-hidden': 'true' }, botName[0]),
    h('div', {}, h('div', { className: 'author' }, botName, h('span', {}, 'APP')), content && h('p', {}, ...format(content, names)), box, !box && picture, buttons.length > 0 && drawButtons(buttons), reactions.length > 0 && h('div', { className: 'reactions' }, reactions.map((emoji) => h('span', {}, emojiIcon(emoji), '1')))),
  );
}

/** A picture that an admin linked to. Whoever hosts it sees who looks at the preview, but not on which page. */
const linked = (image, className = '') => {
  if (!image || image.url.startsWith('attachment:')) return null;
  const problem = (text) => h('p', { className: 'when' }, text);
  // The browser blocks these on a safe page.
  if (!image.url.startsWith('https:')) return problem('Use a link that starts with https:// to see the image here.');
  const picture = h('img', { src: image.url, alt: 'Image', className: `card ${className}`, onerror: () => picture.replaceWith(problem("This image doesn't load. Check the link.")) });
  return picture;
};

const drawFields = (fields, names) =>
  fields?.length > 0 &&
  h('dl', {}, fields.map((f) => h('div', {}, h('dt', {}, f.name), h('dd', {}, ...format(f.value, names)))));

// Discord's numbers for button styles. 0 is a menu, and the last one is a link.
const styles = ['menu', 'blue', 'gray', 'green', 'red', 'gray'];

const drawButtons = (buttons) =>
  h(
    'div',
    { className: 'buttons' },
    buttons.flatMap(({ label, emoji, style, options }) => [
      h('span', { className: styles[style] }, emoji && emojiIcon(emoji), label),
      // Menus are drawn open, so their choices can be seen.
      options && h('ul', { className: 'choices' }, options.map((o) => h('li', {}, o.label, o.description && h('small', {}, o.description)))),
    ]),
  );

const showTime = (ms, look) =>
  new Intl.DateTimeFormat(undefined, look === 't' ? { timeStyle: 'short' } : look === 'D' ? { dateStyle: 'long' } : { dateStyle: 'long', timeStyle: 'short' }).format(ms);

/** The parts of Discord's formatting people use in greetings. */
function format(text, names) {
  const pattern = /(<a?:\w+:\d+>)|<t:(\d+)(?::(\w))?>|<(@&?|#)!?(\d+)>|\*\*([^]+?)\*\*|\*([^*]+?)\*|__([^]+?)__|~~([^]+?)~~|`([^`]+)`|^-# (.+)$/gm;
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(end, match.index));
    end = match.index + match[0].length;
    const [, emoji, time, look, sigil, id, bold, italic, underline, strike, code, small] = match;
    if (emoji) parts.push(emojiIcon(emoji));
    else if (time) parts.push(h('span', { className: 'when' }, showTime(Number(time) * 1000, look)));
    else if (id) parts.push(h('span', { className: 'mention' }, sigil[0] + (names[id] ?? 'unknown')));
    else if (code) parts.push(h('code', {}, code));
    else {
      const [tag, inner] = bold ? ['strong', bold] : italic ? ['em', italic] : underline ? ['u', underline] : strike ? ['s', strike] : ['small', small];
      parts.push(h(tag, {}, ...format(inner, names)));
    }
  }
  return [...parts, text.slice(end)].filter((part) => part !== '');
}
