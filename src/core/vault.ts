// Files of any size, encrypted, in a folder. They go straight to the disk and back, never as a whole through memory.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { open, rename, statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** What stays free on the disk, so that the database can always be written. */
const SPARE = 1024 ** 3;
const [IV, TAG] = [12, 16];

/** place: folders and a name, made of digits only. */
export function filesIn(folder: string, key: Buffer) {
  const pathOf = (place: string[]) => {
    if (!place.every((part) => /^\d{1,20}$/.test(part))) throw new Error('Not a place for a file.');
    return join(folder, ...place);
  };
  return {
    has: (place: string[]) => existsSync(pathOf(place)),
    list: (place: string[]) => (existsSync(pathOf(place)) ? readdirSync(pathOf(place)) : []),
    drop: (place: string[]) => rmSync(pathOf(place), { recursive: true, force: true }),
    /** size: how large it will be, to see whether there is room. */
    async save(place: string[], source: AsyncIterable<Uint8Array>, size: number) {
      const path = pathOf(place);
      mkdirSync(dirname(path), { recursive: true });
      const { bavail, bsize } = await statfs(dirname(path));
      if (bavail * bsize - size < SPARE) throw new Error('The disk is almost full.');
      // Under another name until it's complete, so half a file never passes for one.
      const part = `${path}.part`;
      try {
        const iv = randomBytes(IV);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        await pipeline(source, cipher, async function* (locked) {
          yield iv;
          yield* locked;
          yield cipher.getAuthTag();
        }, createWriteStream(part));
        await rename(part, path);
      } catch (error) {
        rmSync(part, { force: true });
        throw error;
      }
    },
    /** null: no such file. */
    async read(place: string[]): Promise<{ stream: Readable; size: number } | null> {
      const path = pathOf(place);
      if (!existsSync(path)) return null;
      const size = statSync(path).size - IV - TAG;
      const file = await open(path);
      const [iv, tag] = [Buffer.alloc(IV), Buffer.alloc(TAG)];
      try {
        await file.read(iv, 0, IV, 0);
        await file.read(tag, 0, TAG, IV + size);
      } finally {
        await file.close();
      }
      const decipher = createDecipheriv('aes-256-gcm', key, iv).setAuthTag(tag);
      const source = size ? createReadStream(path, { start: IV, end: IV + size - 1 }) : Readable.from([]);
      // An end that comes too early, or a file that was changed, ends the answer with an error.
      source.on('error', (error: Error) => decipher.destroy(error));
      decipher.on('close', () => source.destroy());
      return { stream: source.pipe(decipher), size };
    },
  };
}
