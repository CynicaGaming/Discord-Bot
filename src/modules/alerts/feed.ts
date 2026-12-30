// Reads RSS and Atom. Only what an alert needs, and in one pass: a feed can be written to be slow to read.

export interface FeedItem {
  id: string;
  title: string;
  text: string;
  link: string;
  image: string;
  /** Null if the feed doesn't say. */
  at: number | null;
}
export interface Feed {
  title: string;
  items: FeedItem[];
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, number, hex, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = number ? Number(number) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** From a tag to its end: what is inside, its attributes, and where it stops. Starts looking at `from`. */
function tagIn(xml: string, name: string, from = 0) {
  for (let start = xml.indexOf(`<${name}`, from); start >= 0; start = xml.indexOf(`<${name}`, start + 1)) {
    // <link> isn't <links>.
    if (!/[\s/>]/.test(xml[start + name.length + 1] ?? '')) continue;
    const open = xml.indexOf('>', start);
    if (open < 0) return null;
    const attributes = xml.slice(start + name.length + 1, open);
    if (attributes.endsWith('/')) return { inside: '', attributes, end: open + 1 };
    const close = xml.indexOf(`</${name}`, open);
    if (close < 0) return null;
    return { inside: xml.slice(open + 1, close), attributes, end: close + name.length + 3 };
  }
  return null;
}
const attribute = (attributes: string, name: string) => decode(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes)?.slice(1).find((v) => v !== undefined) ?? '');

/** The text of the first of these tags that has any. */
function textOf(xml: string, ...names: string[]) {
  for (const name of names) {
    const raw = tagIn(xml, name)?.inside.trim();
    if (!raw) continue;
    return raw.startsWith('<![CDATA[') ? raw.slice(9).split(']]>')[0].trim() : decode(raw);
  }
  return '';
}
/** Without tags, as Discord would show those as they are. */
const plain = (html: string) => decode(html.replace(/<(br|\/p|\/div|\/li)[^<>]{0,200}>/gi, '\n').replace(/<[^<>]{0,2000}>/g, '')).replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function linkOf(xml: string) {
  let first = '';
  for (let tag = tagIn(xml, 'link'); tag; tag = tagIn(xml, 'link', tag.end)) {
    const href = attribute(tag.attributes, 'href') || textOf(`<link>${tag.inside}</link>`, 'link');
    const rel = attribute(tag.attributes, 'rel');
    if (!rel || rel === 'alternate') return href;
    first ||= href;
  }
  return first;
}
function imageOf(xml: string) {
  for (const name of ['media:thumbnail', 'media:content', 'enclosure']) {
    const { attributes = '' } = tagIn(xml, name) ?? {};
    const url = attribute(attributes, 'url');
    const type = attribute(attributes, 'type') || attribute(attributes, 'medium');
    if (url && (name === 'media:thumbnail' || /^image/.test(type) || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url))) return url;
  }
  return '';
}

/** Null if it isn't a feed. Links come out whole, also those that the feed cut short. */
export function readFeed(xml: string, address: string, most = 50): Feed | null {
  const name = /<(?:rss|rdf:RDF|channel)[\s>]/.test(xml) ? 'item' : /<feed[\s>]/.test(xml) ? 'entry' : null;
  if (!name) return null;
  const whole = (link: string) => (link && URL.parse(link, address)?.href) || '';
  const items: FeedItem[] = [];
  let head = xml;
  for (let tag = tagIn(xml, name); tag && items.length < most; tag = tagIn(xml, name, tag.end)) {
    if (head === xml) head = xml.slice(0, xml.indexOf(`<${name}`));
    const { inside } = tag;
    const link = whole(linkOf(inside));
    const title = plain(textOf(inside, 'title')).replaceAll('\n', ' ');
    const at = Date.parse(textOf(inside, 'pubDate', 'published', 'dc:date', 'updated'));
    const id = textOf(inside, 'guid', 'id') || link || title;
    if (id && /^https?:/.test(link)) items.push({ id, title, link, text: plain(textOf(inside, 'description', 'summary', 'content:encoded', 'content')), image: whole(imageOf(inside)).replace(/^(?!https?:).*$/, ''), at: Number.isNaN(at) ? null : at });
  }
  return { title: plain(textOf(head, 'title')) || new URL(address).hostname, items };
}
