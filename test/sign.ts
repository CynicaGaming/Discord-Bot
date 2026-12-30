// Signs what is about to be released, for bots that only install signed updates (UPDATE_KEY in start.sh).
//   node test/sign.ts new <file>   makes a key, writes the secret half to the file and shows the half for UPDATE_KEY
//   node test/sign.ts <file>       signs the files that git knows, as they are now, into release.sig
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function signFiles(folder: string, names: string[], pem: string, time = Date.now()) {
  const all = createHash('sha256');
  for (const name of names.filter((n) => n !== 'release.sig').sort()) all.update(`${name}\0${createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')}\n`);
  const signature = sign(null, Buffer.from(`${all.digest('hex')} ${time}`), createPrivateKey(pem)).toString('base64');
  writeFileSync(join(folder, 'release.sig'), `${JSON.stringify({ time, signature })}\n`);
}
export function newKey() {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
}
export const publicHalf = (pem: string) => createPublicKey(pem).export({ type: 'spki', format: 'der' }).toString('base64');

if (import.meta.main) {
  const [first, second] = process.argv.slice(2);
  // Tests run every file in this folder, so this is no mistake.
  if (!first || (first === 'new' && !second)) console.log('Say where the key is, or where a new one goes.');
  else if (first === 'new') {
    const pem = newKey();
    writeFileSync(second, pem, { mode: 0o600, flag: 'wx' });
    console.log(`UPDATE_KEY=${publicHalf(pem)}`);
  } else {
    signFiles('.', execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean), readFileSync(first, 'utf8'));
    console.log('Signed. Add release.sig to the commit.');
  }
}
