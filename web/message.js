// What the bot will post, drawn like Discord does.
import { botLook } from './bot.js';
import { ask, brand, me, server } from './data.js';
import { h, mine } from './dom.js';
import { emojiMark, face, icon } from './icons.js';
import { enter } from './motion.js';
import { relative } from './time.js';
import { segments } from './ui.js';

/** What a variable might become, for the list of variables and the front page. */
export const sampleOf = (name) => ({
  user: `@${me?.user.name ?? 'You'}`, username: me?.user.name ?? 'You', 'user.account': 'you_123', 'user.id': me?.user.id, 'user.joined': 'February 10, 2025', 'user.created': 'June 1, 2020', 'user.level': '5', 'user.rank': '4', 'user.xp': '1,240',
  server: server?.name ?? 'your server', 'server.id': server?.id, 'server.boosts': '7', count: '1,204', level: '5', rank: '4', xp: '1,240', number: '0001', type: 'Support',
  channel: '#general', 'channel.name': 'general', posting: 'banned', reacting: 'warned', action: 'timed out', length: '10 minutes', reason: 'Breaking the rules', title: 'Movie Night on Fridays', name: 'Tidepool', quote: 'I only meant to stay for one game.', prize: 'Gaming Headset', description: 'Thank you for 1,000 members!', winnercount: '1', winners: '@Robin', entries: '128', question: 'What should we play on Friday?', votes: '20', result: 'Minecraft won with 11 votes (55%).', ends: 'in 3 days', host: '@Robin', image: 'https://example.com/headset.png', inviter: '@Robin', invitername: 'Robin', invites: '12', author: '@Robin', authorname: 'Robin', game: 'Celeste', link: 'https://example.com',
  date: new Date().toLocaleDateString(undefined, { dateStyle: 'long' }), time: new Date().toLocaleTimeString(undefined, { timeStyle: 'short' }),
}[name]);

const INLINE = /```(?:\w+\n)?([\s\S]+?)```|`([^`\n]+)`|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\|\|([\s\S]+?)\|\||\*([^*\n]+)\*|(?<!\w)_([^_\n]+)_(?!\w)|\[([^\]\n]+)\]\((https?:[^)\s]+)\)|\{([@#]?[\w.][^}\n]*)\}|(https?:\/\/[^\s<]+)|(?<![\w/.<])(\/[a-z][\w-]*)|(<a?:\w+:\d+>)|<t:(\d+)(?::(\w))?>|<(@&?|#)!?(\d+)>|<\/([\w -]+):\d+>|(@everyone|@here)|\p{Extended_Pictographic}\uFE0F?/gu;
const showTime = (ms, look) => look === 'R' ? relative(ms) : new Intl.DateTimeFormat(undefined, look === 't' ? { timeStyle: 'short' } : look === 'D' ? { dateStyle: 'long' } : { dateStyle: 'long', timeStyle: 'short' }).format(ms);
/** Text as Discord shows it. names maps ids of people, roles and channels to their names. Without it, variables are filled in with samples. */
function inline(text, names) {
  const parts = [];
  let end = 0;
  const mention = (value) => h('span', { className: 'mention' }, value);
  for (const m of text.matchAll(INLINE)) {
    parts.push(text.slice(end, m.index));
    end = m.index + m[0].length;
    const [all, block, code, bold, under, strike, spoiler, italic, italic2, label, , name, url, command, emoji, time, look, sigil, id, slash, loud] = m;
    const more = (inner) => inline(inner, names);
    if (name) {
      // What the bot doesn't know stays as it was typed.
      const value = names ? all : (sampleOf(name) ?? (/^[@#]/.test(name) ? name : all));
      parts.push(/^[@#]/.test(value) ? mention(value) : value);
    } else if (command) parts.push(names ? command : mention(command));
    else parts.push(
      block ? h('pre', {}, block.trim()) : code ? h('code', {}, code) : bold ? h('strong', {}, more(bold)) : under ? h('u', {}, more(under)) : strike ? h('s', {}, more(strike))
      : spoiler ? h('button', { type: 'button', className: 'spoiler', 'aria-label': 'Spoiler', onclick: (e) => e.currentTarget.classList.toggle('open') }, more(spoiler))
      : italic || italic2 ? h('em', {}, more(italic ?? italic2)) : label || url ? h('span', { className: 'link' }, label ?? url)
      : emoji ? emojiMark(emoji) : time ? h('span', { className: 'when' }, showTime(Number(time) * 1000, look)) : id ? mention(sigil[0] + (names?.[id] ?? (id === '0' ? me?.user.name ?? 'You' : 'unknown')))
      : slash ? mention(`/${slash}`) : loud ? mention(loud) : emojiMark(all));
  }
  return [...parts, text.slice(end)].filter((p) => p !== '');
}
/** Headings, lists and quotes go by line. The rest can run across lines. */
export function format(text, names) {
  const out = [];
  let plain = [];
  const flush = () => plain.length && (out.push(h('p', {}, inline(plain.join('\n'), names))), (plain = []));
  let isCode = false;
  for (const line of text.split('\n')) {
    const [, sign, rest] = (!isCode && /^(#{1,3}|-#|>|[-*]|\d+\.) (.*)$/.exec(line)) || [];
    if ((line.match(/```/g)?.length ?? 0) % 2) isCode = !isCode;
    if (!sign) { plain.push(line); continue; }
    flush();
    const words = inline(rest, names);
    if (sign === '>') out.at(-1)?.tagName === 'BLOCKQUOTE' ? out.at(-1).append(h('p', {}, words)) : out.push(h('blockquote', {}, h('p', {}, words)));
    else if (sign === '-#') out.push(h('small', {}, words));
    else if (sign[0] === '#') out.push(h('p', { className: `big big-${sign.length}` }, words));
    else out.push(h('p', { className: 'bullet' }, h('i', {}, /\d/.test(sign) ? sign : '•'), h('span', {}, words)));
  }
  flush();
  return out;
}

/** A picture that an admin linked to. Whoever hosts it sees who looks at the preview, but not on which page. */
function linked(image, className = '') {
  if (!image || image.url.startsWith('attachment:')) return null;
  const problem = (text) => h('p', { className: 'when' }, text);
  // The browser blocks these on a safe page.
  if (!image.url.startsWith('https:')) return problem('Enter a link starting with https:// to preview the image.');
  const picture = h('img', { src: image.url, alt: 'Image', className: `card ${className}`, onerror: () => picture.replaceWith(problem('The image failed to load. Check the link.')) });
  return picture;
}
const now = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const hex = (color) => (typeof color === 'number' ? `#${color.toString(16).padStart(6, '0')}` : color ?? '#f2b84b');
// Discord's numbers for button styles. 0 is a menu, and the last one is a link.
const STYLES = ['menu', 'blue', 'gray', 'green', 'red', 'gray'];
/** picture: an element to put in it. */
function embedBox(embed, names, picture) {
  const small = linked(embed.thumbnail, 'small');
  const box = h('div', { className: `embed${small ? ' with-small' : ''}` },
    embed.author && h('div', { className: 'by' }, embed.author.icon_url && h('img', { src: embed.author.icon_url, alt: '', onerror: (e) => e.target.remove() }), embed.author.name),
    embed.title && h('strong', {}, inline(embed.title, names)), format(embed.description ?? '', names),
    embed.fields?.length > 0 && h('dl', {}, embed.fields.map((f) => h('div', { className: f.inline ? 'beside' : '' }, h('dt', {}, inline(f.name, names)), h('dd', {}, format(f.value, names))))),
    small, linked(embed.image), picture, embed.footer && h('small', {}, embed.footer.text));
  box.style.borderColor = hex(embed.color);
  return box;
}
/** One message, as the bot's server describes it. card: an element to put in it. Nothing in it can be clicked for real, except spoilers. */
export function message({ content = '', embed, moreEmbeds = [], buttons = [], reactions = [], image, card, author, as }, names) {
  const picture = image ? h('img', { src: image, alt: 'Image card', className: 'card' }) : card;
  const box = embed && embedBox(embed, names, picture);
  return h('div', { className: 'message' }, as ? h('img', { className: 'person', src: as.picture, alt: '' }) : author ? h('span', { className: 'person' }, author[0]) : h('span', { className: 'bot' }, face()), h('div', {},
    h('div', { className: 'author' }, h('strong', {}, as?.name ?? author ?? brand.name), !author && h('span', {}, 'APP'), h('time', {}, now.format(Date.now()))),
    content && format(content, names), box, moreEmbeds.map((e) => embedBox(e, names)), !box && picture,
    buttons.length > 0 && h('div', { className: 'fake-buttons' }, buttons.map(({ label, emoji, style, options }) => [
      h('span', { className: STYLES[style] ?? 'gray' }, emoji && emojiMark(emoji), label, style === 0 && icon('down')),
      // Menus are drawn open, so their choices can be seen.
      options && h('ul', { className: 'choices' }, options.map((o) => h('li', {}, o.emoji && [emojiMark(o.emoji), ' '], o.label, o.description && h('small', {}, o.description))))])),
    reactions.length > 0 && h('div', { className: 'fake-buttons reactions' }, reactions.map((r) => h('span', {}, emojiMark(r), '1')))));
}

/** The side of Discord where the channels are, with some that most servers have below the module's own. */
const channelList = ({ category, channels }) => h('div', { className: 'channel-list' }, [
  [category, 'locked', channels],
  ['Text Channels', 'hash', ['general', 'introductions', 'media', 'off-topic'].map((name) => ({ name }))],
  ['Voice Channels', 'volume', ['Lounge', 'Gaming', 'Music'].map((name) => ({ name }))],
].filter(([group], i) => !i || group.toLowerCase() !== category?.toLowerCase()).map(([group, sign, list]) => [group && h('p', {}, h('span', {}, group), icon('down')),
  h('ul', {}, list.map(({ name, isOpen }) => h('li', { className: isOpen ? 'open' : '' }, icon(sign), h('span', {}, name))))]));

/** How it will look in Discord, asked from the bot. The frame stays while the settings change, and only what is different moves. */
export function previewPanel(module, draft) {
  let [tab, focus, shown, run, timer] = [undefined, 0, 0, 0, 0];
  let posts = null;
  let last = '';
  /** The switch between the messages, when there are several. */
  let which = null;
  /** The look of the bot is drawn here. Everything else comes from the bot. */
  const look = module.id === 'bot' && botLook(draft.settings);
  const mode = mine.get('preview', { light: false, narrow: false });
  const feed = h('div', { className: 'discord-feed', 'aria-live': 'polite' }, h('div', { className: 'message ghost' }, h('span', { className: 'bone round' }), h('div', {}, h('span', { className: 'bone' }), h('span', { className: 'bone' }))));
  const place = h('div', { className: 'discord-top' }, h('strong', {}, '\u00a0'));
  const screen = h('div', { className: 'discord' }, place, feed);
  const pick = h('div', { className: 'preview-picks' });
  const flick = (key, name, sign, off) => {
    const button = h('button', { type: 'button', className: 'icon-button', 'data-tip': name, 'aria-label': name, 'aria-pressed': String(mode[key]), onclick: () => {
      mode[key] = !mode[key];
      mine.set('preview', mode);
      button.setAttribute('aria-pressed', mode[key]);
      button.replaceChildren(icon(mode[key] ? sign : off));
      dress();
    } }, icon(mode[key] ? sign : off));
    return button;
  };
  const dress = () => (screen.classList.toggle('light', mode.light), screen.classList.toggle('slim', mode.narrow));
  dress();
  /** by: 0 changes in place, 1 comes from below, 2 and -2 from the sides. */
  function draw(by = 0) {
    shown = Math.min(shown, Math.max(0, posts.length - 1));
    const names = posts.map((p) => p.label).join('|');
    if (names !== last) {
      last = names;
      which = posts.length > 1 ? segments({ label: 'Message', value: shown, options: posts.map((p, i) => ({ value: i, label: p.label })), onchange: (i) => { const way = Math.sign(i - shown); shown = i; draw(way * 2); } }) : null;
      pick.replaceChildren(...(which ? [which] : []));
    } else which?.set(shown);
    const current = posts[shown];
    const channel = server.channels.find((c) => c.id === current?.channel)?.name;
    place.replaceChildren(...(current?.channels ? [h('strong', {}, server.name)] : current?.element ? [icon('user'), h('strong', {}, current.label)] : current?.channel === null ? [icon('user'), h('strong', {}, brand.name), h('small', {}, 'Private Message')] : [icon('hash'), h('strong', {}, channel ?? (current ? 'Where It Is Used' : 'Nothing to Preview'))]));
    const ids = Object.fromEntries([[me.user.id, me.user.name], ...server.roles.map((r) => [r.id, r.name]), ...[...server.channels, ...server.voiceChannels].map((c) => [c.id, c.name])]);
    const fresh = current?.element ?? (current?.channels ? channelList(current.channels) : current ? message(current, ids) : h('p', { className: 'nothing' }, 'Add an entry to preview it.'));
    const old = feed.firstChild;
    const wasReal = old && !old.classList.contains('ghost');
    feed.replaceChildren(fresh);
    if (by || !wasReal) enter(fresh, { x: Math.abs(by) === 2 ? by * 16 : 0, y: by === 1 || !wasReal ? 16 : 0, kind: 'soft' });
    else if (old.textContent !== fresh.textContent) fresh.classList.add('changed');
  }
  async function load(by) {
    clearTimeout(timer);
    const id = ++run;
    try {
      const found = look ? look() : await ask(`modules/${module.id}/preview`, 'POST', { settings: draft.settings, focus, tab });
      // Only the newest answer counts.
      if (id !== run) return;
      const isFirst = !posts;
      posts = found;
      // The tab of a message shows that message.
      if (by || isFirst) shown = Math.max(0, by === 1 && !isFirst ? shown : posts.findIndex((p) => tab && p.label.startsWith(tab)));
      problem.hidden = true;
      draw(by);
    } catch (error) {
      if (id !== run) return;
      problem.hidden = false;
      problem.lastChild.textContent = error.message;
    }
  }
  const problem = h('p', { className: 'preview-problem', role: 'status', hidden: true }, icon('warning'), h('span', {}));
  const element = h('div', { className: 'preview-stage' }, pick, screen, problem, h('div', { className: 'preview-tools' }, h('span', { className: 'push' }), flick('narrow', 'Phone Width', 'phone', 'desktop'), flick('light', "Discord's Light Mode", 'sun', 'moon')));
  return { element, update(nextTab, nextFocus) {
    const isNew = !posts || tab !== nextTab || focus !== nextFocus;
    [tab, focus] = [nextTab, nextFocus];
    if (isNew) return void load(3);
    clearTimeout(timer);
    timer = setTimeout(load, 300, 0);
  } };
}
