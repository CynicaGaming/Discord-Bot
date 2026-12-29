// Tables as files: CSV for spreadsheets, SQL for databases, and secret links that a spreadsheet can read by itself.
import { randomBytes } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Store } from './store.ts';

/** time: milliseconds. isPrivate: names and what people wrote, which a link leaves out unless an administrator wants them in it. */
export interface Column {
  key: string;
  label: string;
  type: 'text' | 'number' | 'time';
  isPrivate?: true;
  /** The table whose rows it tells apart: its own, or one that these rows belong to. */
  keyOf?: string;
}
export type Row = Record<string, string | number | null>;
export interface Table {
  name: string;
  columns: Column[];
  rows: Row[];
}

/** What a module's page answers with when it is a file and not JSON. */
export class Download {
  name: string;
  type: string;
  body: string | Readable;
  /** How large a stream is. */
  size?: number;
  /** Shown in the page, such as a picture, instead of saved. */
  isShown?: boolean;
  constructor(name: string, type: string, body: string | Readable, more: { size?: number; isShown?: boolean } = {}) {
    this.name = name;
    this.type = type;
    this.body = body;
    Object.assign(this, more);
  }
}

/** Times as 2026-12-29 15:40:00, on the clocks of one time zone. */
function clockOf(zone: string) {
  const format = new Intl.DateTimeFormat('sv', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' });
  return (at: string | number) => format.format(Number(at));
}

export function toCsv({ columns, rows }: Pick<Table, 'columns' | 'rows'>, zone: string) {
  const clock = clockOf(zone);
  const cell = (value: string | number | null | undefined, type: Column['type']) => {
    if (value === null || value === undefined) return '';
    if (type !== 'text') return type === 'time' ? clock(value) : String(value);
    // A spreadsheet would run a text that starts like this as a formula, and members write some of these.
    const text = String(value).replace(/^(?=\s*[=+\-@])|^(?=[\t\r])/, "'");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [columns.map((c) => cell(c.label, 'text')), ...rows.map((row) => columns.map((c) => cell(row[c.key], c.type)))].map((line) => `${line.join(',')}\r\n`).join('');
}

const DIALECTS = {
  // SQLite reads it too.
  postgres: { text: 'TEXT', time: 'TIMESTAMP', before: '', quote: (text: string) => `'${text}'` },
  mysql: { text: 'LONGTEXT', time: 'DATETIME', before: 'SET NAMES utf8mb4;\n\n', quote: (text: string) => `'${text.replaceAll('\\', '\\\\')}'` },
  sqlserver: { text: 'NVARCHAR(MAX)', time: 'DATETIME2', before: '', quote: (text: string) => `N'${text}'` },
};
export type Dialect = keyof typeof DIALECTS;
export const isDialect = (name: string): name is Dialect => Object.hasOwn(DIALECTS, name);

/** Statements that make the tables and fill them. */
export function toSql(tables: Table[], zone: string, dialect: Dialect) {
  const { text, time, before, quote } = DIALECTS[dialect];
  const clock = clockOf(zone);
  const TYPES = { text, time, number: 'INTEGER' };
  const value = (v: string | number | null | undefined, type: Column['type']) => {
    if (v === null || v === undefined) return 'NULL';
    if (type === 'number') return String(Number(v));
    return type === 'time' ? `'${clock(v)}'` : quote(String(v).replaceAll('\0', '').replaceAll("'", "''"));
  };
  return before + tables.map(({ name, columns, rows }) => {
    const lines = rows.map((row) => `  (${columns.map((c) => value(row[c.key], c.type)).join(', ')})`);
    const inserts = [];
    // SQL Server takes 1000 rows at a time.
    for (let i = 0; i < lines.length; i += 500) inserts.push(`INSERT INTO ${name} (${columns.map((c) => c.key).join(', ')}) VALUES\n${lines.slice(i, i + 500).join(',\n')};\n`);
    const keys = columns.flatMap((c) => (c.keyOf && c.keyOf !== name ? [`  FOREIGN KEY (${c.key}) REFERENCES ${c.keyOf} (${c.key})`] : []));
    return `CREATE TABLE ${name} (\n${[...columns.map((c) => `  ${c.key} ${TYPES[c.type]}${c.keyOf === name ? ' PRIMARY KEY' : ''}`), ...keys].join(',\n')}\n);\n${inserts.join('')}`;
  }).join('\n');
}

/** token: whoever has it can read the module's tables, without logging in. */
export const linkTable = `
  CREATE TABLE IF NOT EXISTS export_link (
    guild_id  TEXT NOT NULL,
    module_id TEXT NOT NULL,
    token     TEXT NOT NULL UNIQUE,
    is_full   INTEGER NOT NULL,
    PRIMARY KEY (guild_id, module_id)
  )`;
export interface Link {
  guild_id: string;
  module_id: string;
  token: string;
  /** With names and what people wrote. */
  is_full: number;
}
export const links = ({ db }: Store) => ({
  of: (guildId: string, moduleId: string) => db.prepare('SELECT * FROM export_link WHERE guild_id = ? AND module_id = ?').get(guildId, moduleId) as unknown as Link | undefined,
  find: (token: string) => db.prepare('SELECT * FROM export_link WHERE token = ?').get(token) as unknown as Link | undefined,
  /** A new address. The one before it stops working. */
  renew: (guildId: string, moduleId: string, isFull: boolean) =>
    void db.prepare('INSERT OR REPLACE INTO export_link VALUES (?, ?, ?, ?)').run(guildId, moduleId, randomBytes(32).toString('base64url'), Number(isFull)),
  setFull: (guildId: string, moduleId: string, isFull: boolean) => void db.prepare('UPDATE export_link SET is_full = ? WHERE guild_id = ? AND module_id = ?').run(Number(isFull), guildId, moduleId),
  drop: (guildId: string, moduleId: string) => void db.prepare('DELETE FROM export_link WHERE guild_id = ? AND module_id = ?').run(guildId, moduleId),
});
