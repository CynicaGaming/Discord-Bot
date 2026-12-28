#!/bin/sh
# Installs the latest main, then starts the bot. If the download, install or tests fail, the last good version runs.
cd /data || exit 1
if ! touch bot.db; then
  echo "Can't write to /data. Give user id 1000 write access to the folder mounted there, then restart."
  sleep 60
  exit 1
fi
rm -rf new && mkdir new &&
  wget -T 30 -qO new.tgz "$UPDATE_URL" &&
  tar xzf new.tgz -C new --strip-components=1 &&
  (cd new && npm ci --omit=dev --ignore-scripts --no-audit --no-fund && node --test) &&
  rm -rf app && mv new app && echo "Running the latest version." ||
  echo "UPDATE FAILED (see above). Starting the last good version."
# /app is the version built into the image, for when no update has worked yet.
cd app 2>/dev/null || cd /app || exit 1
exec node src/index.ts
