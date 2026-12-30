// Gets a page from an address that someone typed on the website. It must never lead into the network that the bot runs in.
import { lookup } from 'node:dns';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { gunzipSync, inflateSync } from 'node:zlib';

const inner = new BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) inner.addSubnet(address, bits);
for (const [address, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) inner.addSubnet(address, bits, 'ipv6');
const outer = new BlockList();
outer.addSubnet('2000::', 3, 'ipv6');

/** Whether an IP address is one on the internet, and not on a home network or this computer. */
export function isPublic(address: string) {
  const version = isIP(address);
  if (version === 4) return !inner.check(address);
  return version === 6 && outer.check(address, 'ipv6') && !inner.check(address, 'ipv6');
}

export class NotPublic extends Error {
  constructor() {
    super("The address isn't on the internet.");
  }
}

/** Checked while connecting, so a name can't point somewhere else a moment later. */
const lookUp: LookupFunction = (name, options, done) =>
  lookup(name, { ...options, all: true }, (error, found) => {
    if (error) return done(error, '', 0);
    if (!found.length || !found.every(({ address }) => isPublic(address))) return done(new NotPublic(), '', 0);
    if (options.all) return done(null, found);
    done(null, found[0].address, found[0].family);
  });

/**
 * Sends a form to an address that someone typed, and returns the status of the answer. Always encrypted and never redirected, so nothing
 * but the server that owns the name can receive it. isOurs: names that may lead into the bot's own network.
 */
export function sendForm(address: string, form: Record<string, string>, isOurs: (host: string) => boolean): Promise<number> {
  const url = new URL(address);
  if (url.protocol !== 'https:' || isIP(url.hostname.replace(/^\[|\]$/g, ''))) return Promise.reject(new NotPublic());
  const body = new URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const req = https(url, { method: 'POST', agent: false, signal: AbortSignal.timeout(10_000), ...(!isOurs(url.hostname) && { lookup: lookUp }), headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'Discord-Bot' } }, (res) => {
      res.destroy();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject).end(body);
  });
}

/** A web address without a port or a login, or null. */
export function webAddress(text: string) {
  const typed = text.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  if (!url || !/^https?:$/.test(url.protocol) || url.port || url.username || url.password || !url.hostname.includes('.')) return null;
  url.hash = '';
  return url;
}

export async function getText(address: string, { most, hops = 3 }: { most: number; hops?: number }): Promise<string> {
  const url = webAddress(address);
  if (!url || (isIP(url.hostname) && !isPublic(url.hostname))) throw new NotPublic();
  const answer = await new Promise<{ to?: string; body: Buffer }>((resolve, reject) => {
    const get = url.protocol === 'https:' ? https : http;
    const req = get(url, { lookup: lookUp, signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'Discord-Bot (feed reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.5', 'Accept-Encoding': 'gzip, deflate' } }, async (res) => {
      try {
        const { statusCode = 0, headers } = res;
        if (statusCode >= 300 && statusCode < 400 && headers.location) return res.destroy(), resolve({ to: new URL(headers.location, url).href, body: Buffer.alloc(0) });
        if (statusCode !== 200) return res.destroy(), reject(new Error(`${url.hostname} answered ${statusCode}`));
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          if (size > most) throw new Error(`${url.hostname} sent too much`);
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks);
        const packed = headers['content-encoding'];
        resolve({ body: packed === 'gzip' ? gunzipSync(raw, { maxOutputLength: most }) : packed === 'deflate' ? inflateSync(raw, { maxOutputLength: most }) : raw });
      } catch (error) {
        res.destroy();
        reject(error);
      }
    });
    req.on('error', reject).end();
  });
  if (answer.to) {
    if (!hops) throw new Error(`${url.hostname} redirects too often`);
    return getText(answer.to, { most, hops: hops - 1 });
  }
  return answer.body.toString('utf8');
}
