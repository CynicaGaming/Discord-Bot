#!/bin/sh
# Installs the latest main, then starts the bot. If the download, install or tests fail, the last good version runs. A version that
# never gets as far as Discord is taken back at the next start, which Docker does by itself after a crash.
cd /data || exit 1
if ! touch bot.db; then
  echo "Can't write to /data. Give user id 1000 write access to the folder mounted there, then restart."
  sleep 60
  exit 1
fi

# works: written by the bot once it runs. old: the version before the last update. installed, skipped: which version is which.
if [ -e works ]; then
  rm -rf old
elif [ -d old ]; then
  echo "UPDATE TAKEN BACK: the last update didn't start. Running the version before it, and trying again in a day or with the next update."
  rm -rf app && mv old app && mv installed skipped && touch skipped
else
  # The version that used to work didn't either, so it wasn't the update.
  rm -f skipped
fi
rm -f works
[ -n "$(find skipped -mmin +1440 2>/dev/null)" ] && rm -f skipped

rm -rf new && mkdir new
if ! wget -T 30 -qO new.tgz "$UPDATE_URL"; then
  echo "UPDATE FAILED (see above). Starting the last good version."
elif version=$(gunzip -c new.tgz | sha256sum) && [ "$version" = "$(cat skipped 2>/dev/null)" ]; then
  echo "Skipping the update that didn't start."
elif tar xzf new.tgz -C new --strip-components=1 &&
  (cd new && npm ci --omit=dev --ignore-scripts --no-audit --no-fund && node --test); then
  # The same version again is no update, so there is nothing to go back to.
  if [ "$version" = "$(cat installed 2>/dev/null)" ]; then rm -rf app; elif [ -d app ]; then mv app old; fi
  mv new app && echo "$version" >installed && rm -f skipped
  echo "Running the latest version."
else
  echo "UPDATE FAILED (see above). Starting the last good version."
fi
# /app is the version built into the image, for when no update has worked yet.
export WORKS_FILE=/data/works
cd app 2>/dev/null || cd /app || exit 1
exec node src/index.ts
