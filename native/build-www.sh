#!/bin/sh
# Copies the website's files into www/, the folder Capacitor packs into the iPhone app.
# The website itself has no build step; this only leaves out what the app doesn't need.
set -e
cd "$(dirname "$0")/.."
rm -rf www
mkdir www
rsync -a \
  --exclude 'www' --exclude 'ios' --exclude 'android' --exclude 'node_modules' --exclude 'native' \
  --exclude '.git' --exclude '.DS_Store' --exclude '*.md' --exclude 'package*.json' --exclude 'capacitor.config.json' \
  --exclude 'firestore*.rules' --exclude 'design/screenshots' --exclude 'data' --exclude 'sw.js' \
  ./ www/
# the 2026 archive file is only needed by "Bring in 2026", which the app never offers to new users; keep it out of the app
echo "www/ ready: $(find www -type f | wc -l | tr -d ' ') files"
