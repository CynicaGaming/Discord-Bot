// Text fields that know what is written in them: variables, mentions, commands and Discord's formatting light up while typing,
// "{" suggests variables, and the toolbar does the rest. The real textarea lies on top, so typing, undo and screen readers work as always.
import { h, mine, rectOf, view } from './dom.js';
import { emojiMark, icon } from './icons.js';
import { enter } from './motion.js';
import { sampleOf } from './message.js';
import { loadEmoji, server } from './data.js';
import { open as openEmoji } from './emoji.js';
import { openMenu, openSheet, segments } from './ui.js';

const TOKENS = /(```[\s\S]*?```|`[^`\n]+`)|(\{[^{}\n]*\}|<(?:@&?|#)\d+>|@everyone|@here|<a?:\w+:\d+>)|(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\|\|[^|\n]+\|\||\*[^*\n]+\*)|(^(?:#{1,3}|-#|>|[-*]) )|(\[[^\]\n]+\]\(https?:[^)\s]+\)|https?:\/\/\S+)|((?<![\w/.])\/[a-z][\w-]*)|(\p{Extended_Pictographic}\uFE0F?)/gmu;
const KINDS = ['code', 'variable', 'mark', 'sign', 'link', 'command', 'emoji'];

/** Every variable of a field: [{ token, label, help, group, example }]. values: the settings next to it. */
export function variablesOf(field, values) {
  const groups = field.placeholders ?? {};
  const one = (group, name, { label, help }) => ({ token: `{${name}}`, label, help, group, example: sampleOf(name) });
  // A member who is entered has everything the member in the first group has.
  const ofMember = Object.entries(Object.values(groups)[0] ?? {}).map(([key, about]) => [key === 'user' ? '' : `.${key.replace('user.', '')}`, about]);
  // Names are nicer to read, but only an id tells two with the same name apart.
  const mentions = (group, list, sign, code, about) => list.map((o) => {
    const isClear = !/[{}]/.test(o.name) && list.filter((other) => other.name === o.name).length === 1;
    return { token: isClear ? `{${sign}${o.name}}` : `<${code}${o.id}>`, label: o.name, help: about(o), group, color: o.color, example: `${sign}${o.name}` };
  });
  return [
    ...(values?.[field.placeholdersFrom] ?? []).filter(({ name }) => name).flatMap(({ name, kind }) => (kind === 'member' ? ofMember.map(([key, about]) => one('Inputs', name + key, about)) : [one('Inputs', name, { label: name, help: 'Value entered by the member.' })])),
    ...Object.entries(groups).flatMap(([group, names]) => Object.entries(names).map(([name, about]) => one(group, name, about))),
    ...(field.mentions ? [
      { token: '@everyone', label: 'Everyone', help: 'Notifies every member.', group: 'Notify', example: '@everyone' }, { token: '@here', label: 'Online Members', help: 'Notifies the members who are online.', group: 'Notify', example: '@here' },
      ...mentions('Roles', server.roles, '@', '@&', () => ''), ...mentions('Channels', server.channels, '#', '#', (c) => (c.category ? `Links to this channel, in ${c.category}.` : 'Links to this channel.'))] : []),
  ];
}
const example = (v) => v.example && h('span', { className: /^[@#]/.test(v.example) ? 'mention' : 'example' }, v.example);

/** All variables at once: search, filter by kind, and see what each becomes. */
export function openLibrary(field, values, insert) {
  const all = variablesOf(field, values);
  const groups = [...new Set(all.map((v) => v.group))];
  const recent = mine.get('variables', []);
  let [group, search, shown] = ['', '', 60];
  const list = h('div', { className: 'library-list', role: 'list', onscroll: () => list.scrollTop + list.clientHeight > list.scrollHeight - 300 && shown < found().length && ((shown += 60), draw(false)) });
  const found = () => all.filter((v) => (!group || v.group === group) && `${v.token} ${v.label} ${v.help}`.toLowerCase().includes(search)).sort((a, b) => (search ? b.label.toLowerCase().startsWith(search) - a.label.toLowerCase().startsWith(search) : 0));
  function draw(isNew = true) {
    if (isNew) (shown = 60), (list.scrollTop = 0);
    let last;
    const items = [...(!search && !group ? recent.map((t) => all.find((v) => v.token === t)).filter(Boolean).map((v) => ({ ...v, group: 'Recently Used' })) : []), ...found().slice(0, shown)];
    list.replaceChildren(...items.flatMap((v) => [
      v.group !== last && h('h3', {}, (last = v.group)),
      h('button', { type: 'button', role: 'listitem', className: 'library-item', onclick: () => {
        mine.set('variables', [v.token, ...recent.filter((t) => t !== v.token)].slice(0, 4));
        close();
        insert(v.token);
      } }, h('code', { className: 'variable' }, v.token), h('span', {}, h('strong', {}, v.label), v.help && h('small', {}, v.help)), example(v)),
    ]).filter(Boolean), ...(items.length ? [] : [h('p', { className: 'menu-empty' }, 'No results.')]));
    if (isNew) enter(list, { y: 8, kind: 'soft' });
  }
  const input = h('input', { type: 'search', placeholder: 'Search variables', 'aria-label': 'Search Variables', oninput: () => ((search = input.value.trim().toLowerCase()), draw()) });
  const kinds = groups.length > 1 && segments({ label: 'Kind', value: '', options: [{ value: '', label: 'All' }, ...groups.map((g) => ({ value: g, label: g }))], onchange: (g) => ((group = g), draw()) });
  const close = openSheet({ title: 'Variables', middle: true, className: 'library', content: [h('div', { className: 'library-top' }, h('span', { className: 'search-box' }, icon('search'), input), kinds), list] });
  draw();
  input.focus();
}

/** attach: adds a button for files, and runs when it is clicked. set(text) runs on every change. field: { multiline, maxLength, placeholders, mentions, label }. values: the settings next to it. */
export function editor({ id, field, value, set, values, describe = {}, attach }) {
  let variables = [];
  let known = new Set();
  let inputs = null;
  /** The inputs of a command can change while its text is open. */
  function learn() {
    const now = JSON.stringify((values?.[field.placeholdersFrom] ?? []).map(({ name, kind }) => [name, kind]));
    if (now === inputs) return;
    inputs = now;
    variables = variablesOf(field, values);
    known = new Set(variables.map((v) => v.token));
  }
  learn();
  /** One with choices of its own, such as {random:1-100}, is known by what comes before them. */
  const isKnown = (token) => token[0] !== '{' || known.has(token) || (token.includes(':') && variables.some((v) => v.token.startsWith(token.slice(0, token.indexOf(':') + 1))));
  const paint = h('div', { className: 'editor-paint', 'aria-hidden': 'true' });
  const input = h('textarea', { id, value, maxLength: field.maxLength, rows: 1, 'data-emoji': field.emoji ?? (field.multiline ? 'any' : null), autocomplete: 'off', spellcheck: true, 'aria-autocomplete': 'list', ...describe, oninput: () => type(), onkeydown: onKey, onfocus: () => (learn(), draw()), onclick: () => suggest(), onblur: () => setTimeout(hide, 120), onkeyup: (e) => /^Arrow(Left|Right)|Home|End/.test(e.key) && suggest() });
  const counter = h('span', { className: 'counter' });
  const hint = h('p', { className: 'editor-hint', hidden: true });

  // ---------- Colors ----------
  function draw() {
    learn();
    const text = input.value;
    const parts = [];
    let end = 0;
    let wrong = null;
    for (const m of text.matchAll(TOKENS)) {
      if (m.index > end) parts.push(text.slice(end, m.index));
      end = m.index + m[0].length;
      const kind = KINDS[m.slice(1).findIndex((g) => g !== undefined)];
      const isWrong = kind === 'variable' && variables.length && !isKnown(m[0]);
      if (isWrong) wrong ??= m;
      parts.push(h('span', { className: `t-${kind}${isWrong ? ' wrong' : ''}` }, m[0]));
    }
    paint.replaceChildren(...parts, text.slice(end), '\u200b');
    counter.textContent = `${text.length} / ${field.maxLength}`;
    counter.classList.toggle('near', text.length > field.maxLength * 0.9);
    counter.hidden = !field.multiline && text.length < field.maxLength * 0.7;
    // A typo in a variable would be posted as it is, so say so and offer the closest one.
    const close = wrong && variables.map((v) => [distance(v.token.toLowerCase(), wrong[0].toLowerCase()), v]).sort(([a], [b]) => a - b)[0];
    hint.hidden = !wrong;
    if (wrong) hint.replaceChildren(icon('warning'), h('span', {}, h('code', { className: 'variable' }, wrong[0]), ' is not a variable here.'), ...(close[0] <= 4 ? [h('button', { type: 'button', className: 'text-button', onclick: () => replace(wrong.index, wrong.index + wrong[0].length, close[1].token) }, `Use ${close[1].token}`)] : []));
  }
  function type() {
    if (!field.multiline && input.value.includes('\n')) input.value = input.value.replace(/\n/g, ' ');
    draw();
    set(input.value);
    suggest();
  }
  /** Through the browser, so that undo takes it back. */
  function replace(from, to, text, at = from + text.length, until = at) {
    input.focus();
    input.setSelectionRange(from, to);
    if (!document.execCommand('insertText', false, text)) (input.setRangeText(text), type());
    input.setSelectionRange(at, until);
  }
  const insert = (text) => replace(input.selectionStart, input.selectionEnd, text);

  // ---------- Suggestions ----------
  const box = h('div', { className: 'suggest', role: 'listbox', id: `${id}-suggest`, popover: 'manual', 'aria-label': 'Suggestions' });
  let [items, active, from] = [[], 0, 0];
  let emoji = null;
  function hide() {
    if (box.isConnected && box.matches(':popover-open')) box.hidePopover();
    items = [];
    input.removeAttribute('aria-activedescendant');
    paint.classList.remove('ghost');
  }
  function suggest(isAsked = false) {
    const at = input.selectionStart;
    if (at !== input.selectionEnd || !variables.length) return hide();
    const before = input.value.slice(0, at);
    const [open] = isAsked ? [''] : /\{[@#]?[^{}\n]{0,30}$|(?<![\w])[@#][\w-]{0,30}$|(?<![\w]):[a-z]{2,20}$/.exec(before) ?? [];
    if (open === undefined) return hide();
    from = at - open.length;
    if (open[0] === ':') {
      if (!emoji) return void loadEmoji().then((list) => ((emoji = list), suggest()), () => {});
      const wanted = open.slice(1);
      items = emoji.filter((e) => `${e.label} ${e.tags}`.toLowerCase().includes(wanted)).sort((a, b) => b.label.toLowerCase().startsWith(wanted) - a.label.toLowerCase().startsWith(wanted)).slice(0, 30).map((e) => ({ token: e.value, label: e.label, emoji: e.value }));
    } else {
      const wanted = open.replace(/^\{/, '').toLowerCase();
      const score = (v) => (v.token.slice(1).toLowerCase().startsWith(wanted) ? 0 : v.label.toLowerCase().startsWith(wanted) ? 1 : `${v.token} ${v.label}`.toLowerCase().includes(wanted) ? 2 : 3);
      items = variables.map((v) => [score(v), v]).filter(([n]) => n < 3).sort(([a], [b]) => a - b).slice(0, 40).map(([, v]) => v);
    }
    if (!items.length || (items.length === 1 && items[0].token === open)) return hide();
    active = 0;
    box.replaceChildren(...items.map((v, i) => h('div', { className: 'option', role: 'option', id: `${id}-s${i}`, onpointerdown: (e) => (e.preventDefault(), accept(i)), onpointermove: () => active !== i && light(i) },
      v.emoji ? emojiMark(v.emoji) : h('code', { className: 'variable' }, v.token), h('span', { className: 'option-text' }, h('span', { className: 'option-label' }, v.label)), example(v))));
    if (!box.isConnected) root.append(box);
    if (!box.matches(':popover-open')) (box.showPopover(), enter(box, { y: -8, kind: 'soft' }));
    const c = caret(from);
    box.style.left = `${Math.max(8, Math.min(c.left - 8, view.width - box.offsetWidth - 8))}px`;
    // Under the line, or over it when there is more room. Never taller than that.
    const [under, over] = [view.height - c.bottom - 14, c.top - 14];
    box.style.maxHeight = '';
    const isUnder = box.offsetHeight <= under || under >= over;
    box.style.maxHeight = `${Math.max(60, Math.min(268, isUnder ? under : over))}px`;
    box.style.top = `${isUnder ? c.bottom + 6 : c.top - box.offsetHeight - 6}px`;
    light(0);
    // The rest of the best match stands behind the caret, for Tab.
    const rest = items[0].token.toLowerCase().startsWith(open.toLowerCase()) && !input.value.slice(at).split('\n')[0] ? items[0].token.slice(open.length) : '';
    const isLast = at === input.value.length;
    paint.classList.toggle('ghost', !!rest && isLast);
    paint.dataset.ghost = rest;
  }
  function light(i) {
    box.children[active]?.classList.remove('active');
    active = i;
    box.children[i].classList.add('active');
    box.children[i].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', `${id}-s${i}`);
  }
  function accept(i) {
    const { token } = items[i];
    const [a, b] = [from, input.selectionStart];
    // A closing brace that is already there isn't doubled.
    const extra = input.value[b] === '}' && token.endsWith('}') ? 1 : 0;
    hide();
    replace(a, b + extra, token);
    hide();
  }
  /** Where a letter is on screen. The painted copy has the same letters in the same places. */
  function caret(index) {
    const walk = document.createTreeWalker(paint, NodeFilter.SHOW_TEXT);
    for (let left = index, node; (node = walk.nextNode()); left -= node.length) {
      if (left > node.length) continue;
      const range = document.createRange();
      range.setStart(node, left);
      return rectOf(range);
    }
    return rectOf(paint);
  }

  // ---------- Formatting ----------
  /** Puts signs around what is selected, or takes them away again. */
  function wrap(a, b = a, sample = 'text') {
    const [s, e] = [input.selectionStart, input.selectionEnd];
    const text = input.value;
    if (text.slice(s - a.length, s) === a && text.slice(e, e + b.length) === b) return replace(s - a.length, e + b.length, text.slice(s, e), s - a.length, e - a.length);
    const inner = text.slice(s, e) || sample;
    replace(s, e, a + inner + b, s + a.length, s + a.length + inner.length);
  }
  /** Puts a sign in front of every selected line, or takes it away again. */
  function lines(sign) {
    const text = input.value;
    const s = text.lastIndexOf('\n', input.selectionStart - 1) + 1;
    const next = text.indexOf('\n', input.selectionEnd);
    const e = next < 0 ? text.length : next;
    const rows = text.slice(s, e).split('\n');
    const has = rows.every((r) => r.startsWith(sign));
    const done = rows.map((r) => (has ? r.slice(sign.length) : sign + r.replace(/^(#{1,3}|>|[-*]) /, ''))).join('\n');
    replace(s, e, done, s, s + done.length);
  }
  const TOOLS = field.multiline ? [
    ['bold', 'Bold', () => wrap('**'), 'Ctrl B'], ['italic', 'Italic', () => wrap('*'), 'Ctrl I'], ['underline', 'Underline', () => wrap('__'), 'Ctrl U'], ['strike', 'Strikethrough', () => wrap('~~')], null,
    ['heading', 'Heading', () => lines('# ')], ['quote', 'Quote', () => lines('> ')], ['rows', 'List', () => lines('- ')], null,
    ['code', 'Code', () => (input.value.slice(input.selectionStart, input.selectionEnd).includes('\n') ? wrap('```\n', '\n```') : wrap('`'))], ['hide', 'Spoiler', () => wrap('||')], ['link', 'Link', () => wrap('[', '](https://example.com)', 'words')],
  ] : [];
  function onKey(e) {
    if (items.length) {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (by) return e.preventDefault(), light((active + by + items.length) % items.length);
      if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), accept(active);
      if (e.key === 'Escape') return e.preventDefault(), e.stopPropagation(), hide();
    }
    if (e.key === 'Enter' && !field.multiline) return e.preventDefault();
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === ' ') return e.preventDefault(), suggest(true);
    const tool = TOOLS.find((t) => t?.[3] === `Ctrl ${e.key.toUpperCase()}`);
    if (tool) e.preventDefault(), tool[2]();
  }
  // On a phone only the usual ones are shown, and the rest behind a button.
  const USUAL = ['bold', 'italic', 'rows', 'link'];
  const button = ([sign, name, run, key]) => h('button', { type: 'button', className: `tool${USUAL.includes(sign) || sign === 'clip' ? '' : ' rare'}`, 'aria-label': name, 'data-tip': name, 'data-key': key, onpointerdown: (e) => e.preventDefault(), onclick: run }, icon(sign));
  const library = variables.length > 0 && h('button', { type: 'button', className: 'tool wide', 'aria-label': 'Insert Variable', 'data-tip': 'All Variables', 'data-key': '{', 'aria-haspopup': 'dialog', onclick: () => openLibrary(field, values, insert) }, icon('braces'), field.multiline && h('span', {}, 'Variables'));
  const smile = field.multiline && h('button', { type: 'button', className: 'tool', 'aria-label': 'Emoji', 'data-tip': 'Emoji', 'data-key': ':', 'aria-haspopup': 'dialog', onpointerdown: (e) => e.preventDefault(), onclick: () => openEmoji(smile, input) }, icon('smile'));
  const more = field.multiline && h('button', { type: 'button', className: 'tool more', 'aria-label': 'More Formatting', 'aria-expanded': 'false', onpointerdown: (e) => e.preventDefault(), onclick: () => more.setAttribute('aria-expanded', more.parentElement.classList.toggle('all')) }, icon('more'));
  const area = h('div', { className: 'editor-area' }, paint, input);
  const root = h('div', { className: `editor${field.multiline ? ' tall' : ''}`, oncontextmenu: (e) => {
    // Shift opens the browser's own menu, which has the spelling suggestions.
    if (e.shiftKey || !e.target.closest('.editor-area')) return;
    e.preventDefault();
    const has = input.selectionStart !== input.selectionEnd;
    const chosen = () => input.value.slice(input.selectionStart, input.selectionEnd);
    openMenu({ at: { x: e.clientX, y: e.clientY }, title: field.label, search: false, options: [
      ...(has ? [{ value: () => (navigator.clipboard.writeText(chosen()), insert('')), label: 'Cut', keys: 'Ctrl X' }, { value: () => navigator.clipboard.writeText(chosen()), label: 'Copy', keys: 'Ctrl C' }] : []),
      { value: () => navigator.clipboard.readText().then(insert, () => {}), label: 'Paste', keys: 'Ctrl V' }, { value: () => (input.focus(), input.select()), label: 'Select All', keys: 'Ctrl A' },
      ...(has ? TOOLS.slice(0, 4).map(([sign, label, run, keys]) => ({ value: run, label, icon: sign, keys, group: 'Format' })) : []),
      ...(variables.length ? [{ value: () => openLibrary(field, values, insert), label: 'Insert Variable', icon: 'braces', group: 'Insert' }] : []),
    ].map((o) => ({ group: 'Edit', ...o })), onpick: (run) => setTimeout(run, 160) });
  } }, field.multiline && h('div', { className: 'toolbar', role: 'toolbar', 'aria-label': 'Formatting' }, TOOLS.map((t) => (t ? button(t) : h('i', {}))), attach && button(['clip', 'Attach Files', attach]), smile, more, h('span', { className: 'push' }), library), h('div', { className: 'editor-line' }, area, !field.multiline && library), counter, hint);
  draw();
  root.insert = insert;
  return root;
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
