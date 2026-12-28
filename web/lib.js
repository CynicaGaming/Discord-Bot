// Shared by every page: building elements, short notices, and talking to the server.

const toast = document.getElementById('toast');

/** Builds an element. Text always goes in as text, never as HTML, so names can't inject anything. */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key in element && key !== 'list') element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat().filter((child) => child != null && child !== false));
  return element;
}

let toastTimer;
export function say(text, isError = false) {
  toast.textContent = text;
  toast.className = isError ? 'show error' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.className = ''), isError ? 8000 : 3000);
}

export async function api(path, method = 'GET', body) {
  const isFile = body instanceof Blob;
  const response = await fetch(`/api/${path}`, {
    method,
    headers: body ? { 'Content-Type': isFile ? body.type : 'application/json' } : {},
    body: isFile ? body : body && JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({ error: `The website answered ${response.status}. Try again.` }));
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

/** Shows an emoji: a character as it is, one of the server's own as its picture. */
export function emojiIcon(value) {
  const [, id] = /^<a?:\w+:(\d+)>$/.exec(value) ?? [];
  return id ? h('img', { className: 'emoji-icon', src: `https://cdn.discordapp.com/emojis/${id}.webp?size=48`, alt: '' }) : h('span', { className: 'emoji-icon', 'aria-hidden': 'true' }, value);
}
