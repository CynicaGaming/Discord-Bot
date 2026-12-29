// The website itself: everything in web/ that a browser can use, read once at startup.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { headers, HttpError } from './http.ts';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};
const webFolder = new URL('../../web/', import.meta.url);
const files: Record<string, { type: string; body: Buffer; packed: Buffer | null; tag: string }> = {};
for (const name of readdirSync(webFolder)) {
  const type = types[extname(name)];
  if (!type) continue;
  const body = readFileSync(new URL(name, webFolder));
  // Fonts are packed already.
  const packed = type === 'font/woff2' ? null : gzipSync(body);
  files[name === 'index.html' ? '/' : `/${name}`] = { type, body, packed, tag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 16)}"` };
}

export function sendFile(name: string, req: IncomingMessage, res: ServerResponse, secure: boolean) {
  const found = Object.hasOwn(files, name) && files[name];
  if (!found) throw new HttpError(404, 'Not found.');
  // no-cache: browsers and Cloudflare check for a new version after every update.
  const about = { ...headers, 'Cache-Control': found.type === 'font/woff2' ? 'max-age=604800' : 'no-cache', ETag: found.tag, Vary: 'Accept-Encoding', ...(secure && { 'Strict-Transport-Security': 'max-age=31536000' }) };
  if (req.headers['if-none-match']?.replace(/^W\//, '') === found.tag) return res.writeHead(304, about).end();
  const packed = /\bgzip\b/.test(req.headers['accept-encoding']?.toString() ?? '') && found.packed;
  res.writeHead(200, { ...about, 'Content-Type': found.type, ...(packed && { 'Content-Encoding': 'gzip' }) }).end(packed || found.body);
}
