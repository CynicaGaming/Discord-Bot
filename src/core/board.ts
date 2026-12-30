// A leaderboard as a picture, for every module that has one.
import { createCanvas } from '@napi-rs/canvas';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, type Guild } from 'discord.js';
import { linkTo } from './address.ts';
import { defaultColor } from './embed.ts';
import { drawAvatar, fetchAvatar, fitText } from './image.ts';
import { namesOf } from './people.ts';
import type { Store } from './store.ts';

/** share: how long its bar is, from 0 to 1. */
export interface Place { place: number; name: string; avatar: Uint8Array | null; hasLeft: boolean; text: string; note?: string; share: number }

const [WIDTH, TOP, ROW, RADIUS, EDGE] = [1000, 104, 102, 33, 44];
const MEDALS = ['#f2b84b', '#c3ccd1', '#cf8a55'];

/** Two columns, because Discord shows a tall picture so small that nobody could read it. */
export async function drawBoard(title: string, accent: string, page: string, places: Place[]): Promise<Buffer> {
  const columns = places.length > 5 ? 2 : 1;
  const canvas = createCanvas(WIDTH, TOP + Math.ceil(places.length / columns) * ROW + 14);
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.roundRect(0, 0, WIDTH, canvas.height, 24);
  ctx.clip();
  ctx.fillStyle = '#1c2c33';
  ctx.fillRect(0, 0, WIDTH, canvas.height);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 10, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(fitText(ctx, title, 700, 44, 660), EDGE, 70);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a9b8bd';
  ctx.fillText(fitText(ctx, page, 600, 26, 220), WIDTH - EDGE, 66);

  const [gap, perColumn] = [40, Math.ceil(places.length / columns)];
  const width = (WIDTH - EDGE * 2 - gap * (columns - 1)) / columns;
  for (const [i, { place, name, avatar, hasLeft, text, note, share }] of places.entries()) {
    const left = EDGE + Math.floor(i / perColumn) * (width + gap);
    const middle = TOP + (i % perColumn) * ROW + ROW / 2 - 6;
    ctx.textAlign = 'center';
    ctx.fillStyle = MEDALS[place - 1] ?? '#a9b8bd';
    ctx.fillText(fitText(ctx, String(place), 700, 34, 52), left + 26, middle + 12);
    await drawAvatar(ctx, avatar, left + 100, middle, RADIUS, MEDALS[place - 1] ?? '#3a4d55');
    const start = left + 154;
    const room = left + width - start;
    ctx.textAlign = 'left';
    ctx.fillStyle = hasLeft ? '#a9b8bd' : '#ffffff';
    ctx.fillText(fitText(ctx, name, 650, 30, room), start, middle - 11);
    ctx.fillStyle = '#c9d4d8';
    ctx.fillText(fitText(ctx, text, 600, 23, note ? room / 2 : room), start, middle + 18);
    if (note) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#a9b8bd';
      ctx.fillText(fitText(ctx, note, 500, 23, room / 2), left + width, middle + 18);
    }
    for (const [part, color] of [[1, '#33464e'], [share, accent]] as const) {
      ctx.beginPath();
      ctx.roundRect(start, middle + 29, Math.max(8, room * part), 8, 4);
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  return canvas.encode('png');
}

interface Board {
  guild: Guild;
  store: Store;
  title: string;
  /** For this page only, the best first. */
  rows: (Pick<Place, 'text' | 'note' | 'share'> & { id: string })[];
  page: number;
  /** How many there are on each page, but the last. */
  perPage: number;
  pages: number;
  /** The custom id of a button that leads to a page. */
  turn(page: number): string;
  /** The module whose page on the website has all of it. */
  module: string;
}

/** The message with it. It also takes the place of one from before, when these were text. */
export async function boardMessage({ guild, store, title, rows, page, perPage, pages, turn, module }: Board) {
  const ids = rows.map((r) => r.id);
  // If the lookup is slow, everyone counts as still here.
  const members = await guild.members.fetch({ user: ids, time: 1500 }).catch(() => null);
  const names = await namesOf({ guild, store }, ids.filter((id) => !members?.has(id)));
  const places = await Promise.all(rows.map(async ({ id, ...row }, i) => {
    const member = members?.get(id);
    const user = member?.user ?? guild.client.users.cache.get(id);
    return { ...row, place: page * perPage + i + 1, name: member?.displayName ?? names.get(id) ?? 'Left the Server', avatar: user ? await fetchAvatar(user) : null, hasLeft: !!members && !member };
  }));
  const png = await drawBoard(title, defaultColor(store, guild.id), pages > 1 ? `Page ${page + 1} of ${pages}` : '', places);
  // For people who can't see the picture.
  const description = `${title}. ${places.map((p) => `${p.place}. ${p.name}, ${[p.text, p.note].filter(Boolean).join(', ')}`).join('. ')}`.slice(0, 1000);
  const button = (label: string, to: number) => new ButtonBuilder().setCustomId(turn(to)).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(to < 0 || to >= pages);
  const link = linkTo(`page/${guild.id}/${module}`);
  const buttons = [
    ...(pages > 1 ? [button('Previous', page - 1), button('Next', page + 1)] : []),
    ...(link ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Full Leaderboard').setURL(link)] : []),
  ];
  return { files: [new AttachmentBuilder(png, { name: 'leaderboard.png', description })], embeds: [], attachments: [], components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [] };
}
