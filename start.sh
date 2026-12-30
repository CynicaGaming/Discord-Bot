#!/bin/sh
# Installs the latest main, then starts the bot. If the download, install or tests fail, the last good version runs. A version that
# never gets as far as Discord is taken back at the next start, which Docker does by itself after a crash.
# Lines like those of src/core/output.ts.
say() { printf '%s %-19s %s\n' "$1" "$2" "$3"; }
failed() {
  say 🔴 Update "$1. Starting the last good version. More in /data/update.log"
  if grep -q 'failing tests:' update.log; then sed '1,/failing tests:/d' update.log; else tail -n 20 update.log; fi | head -n 40 | sed 's/^/      /'
}

# With UPDATE_KEY set, only versions signed by whoever has the key are installed, whatever happens to the GitHub account. This part comes
# with the image, so an update can't change it before it was checked. test/sign.ts makes keys and signatures, and counts the files the same way.
CHECK_SIGNATURE='
const { createHash, createPublicKey, verify } = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const [folder, key, seen] = process.argv.slice(1);
const files = fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => !f.isDirectory()).map((f) => {
  if (!f.isFile()) throw new Error("Only plain files can be signed: " + f.name);
  return path.relative(folder, path.join(f.parentPath, f.name));
}).filter((name) => name !== "release.sig").sort();
const all = createHash("sha256");
for (const name of files) all.update(name + "\0" + createHash("sha256").update(fs.readFileSync(path.join(folder, name))).digest("hex") + "\n");
if (!fs.existsSync(path.join(folder, "release.sig"))) throw new Error("It has no signature.");
const { time, signature } = JSON.parse(fs.readFileSync(path.join(folder, "release.sig"), "utf8"));
const publicKey = createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" });
if (!Number.isSafeInteger(time) || !verify(null, Buffer.from(all.digest("hex") + " " + time), publicKey, Buffer.from(signature, "base64"))) throw new Error("The signature is wrong.");
if (fs.existsSync(seen) && time < Number(fs.readFileSync(seen, "utf8"))) throw new Error("It is older than the one that is installed.");
fs.writeFileSync(seen, String(time));
'

printf '\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n  Discord-Bot\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n'
cd /data || exit 1
if ! touch bot.db; then
  say 🔴 Storage "Can't write to /data. Give user id 1000 write access to the folder mounted there, then restart"
  sleep 60
  exit 1
fi

# works: written by the bot once it runs. old: the version before the last update. installed, skipped: which version is which.
if [ -e works ]; then
  rm -rf old
elif [ -d old ]; then
  say 🟡 Update "Taken back: the last update didn't start. Running the version before it, and trying again in a day or with the next update"
  rm -rf app && mv old app && mv installed skipped && touch skipped
else
  # The version that used to work didn't either, so it wasn't the update.
  rm -f skipped
fi
rm -f works
[ -n "$(find skipped -mmin +1440 2>/dev/null)" ] && rm -f skipped

say 🔵 Update "Installing and testing the newest version"
rm -rf new && mkdir new
if ! wget -T 30 -qO new.tgz "$UPDATE_URL" >update.log 2>&1; then
  failed "Couldn't download the update"
elif version=$(gunzip -c new.tgz 2>>update.log | sha256sum) && [ "$version" = "$(cat skipped 2>/dev/null)" ]; then
  say 🟡 Update "Skipped the update that didn't start"
elif ! tar xzf new.tgz -C new --strip-components=1 >>update.log 2>&1; then
  failed "The update couldn't be unpacked"
elif [ -n "$UPDATE_KEY" ] && ! node -e "$CHECK_SIGNATURE" new "$UPDATE_KEY" signed >>update.log 2>&1; then
  failed "The update isn't signed with your key, so it wasn't installed"
elif (cd new &&
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund && node --test) >>update.log 2>&1; then
  # The same version again is no update, so there is nothing to go back to.
  if [ "$version" = "$(cat installed 2>/dev/null)" ]; then
    rm -rf app
    news="Up to date"
  else
    [ -d app ] && mv app old
    news="New version installed"
  fi
  mv new app && echo "$version" >installed && rm -f skipped
  say 🟢 Update "$news"
else
  failed "The update couldn't be installed or didn't pass its tests"
fi
# /app is the version built into the image, for when no update has worked yet.
export WORKS_FILE=/data/works
cd app 2>/dev/null || cd /app || exit 1
exec node src/index.ts
