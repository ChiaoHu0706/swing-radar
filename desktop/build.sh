#!/usr/bin/env bash
# Packs the website into a Windows program: desktop/out/Swing-Radar-Setup-<version>.exe. Run it in Git Bash on Windows, with the project ID in front:
#   GCLOUD_PROJECT=<project ID> bash desktop/build.sh
# --stage stops before packing and leaves a folder that Electron can run, for desktop/test.js. Everything is built in a temporary folder, not in the project.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${GCLOUD_PROJECT:?is not set: put the project ID in front of this command}"
export ELECTRON_BUILDER_COMPRESSION_LEVEL="${ELECTRON_BUILDER_COMPRESSION_LEVEL:-3}" # the default of 9 takes many times longer for a slightly smaller file
WORK="${TMPDIR:-/tmp}/swing-radar-desktop"
bash google/assemble.sh
mkdir -p "$WORK"
rm -rf "$WORK/web" "$WORK/out"
cp desktop/*.js desktop/*.json desktop/*.png desktop/*.nsh "$WORK/"
cp -r dist "$WORK/web"
# The address of the website, and the security policy for the packed page. Newer pages bring the policy of the website with them
node -e '
const { headers } = require("./firebase.json").hosting.headers.find((x) => x.headers.some((h) => h.key === "Content-Security-Policy"));
require("fs").writeFileSync(process.argv[1], JSON.stringify({ SITE: `https://${process.env.GCLOUD_PROJECT}.firebaseapp.com`, POLICY: headers.find((h) => h.key === "Content-Security-Policy").value }));
' "$WORK/site.json"
(
  cd "$WORK"
  # The packages are reused the next time, until package-lock.json changes
  if ! cmp -s package-lock.json node_modules/.lock; then
    npm ci --ignore-scripts --no-audit --no-fund --silent
    node node_modules/electron/install.js
    cp package-lock.json node_modules/.lock
  fi
)
[ "${1:-}" = --stage ] && { echo "staged: $WORK"; exit 0; }
(
  cd "$WORK"
  npx electron-builder --win --publish never "-c.directories.output=out" "-c.extraMetadata.version=$(cat "$OLDPWD/VERSION")"
)
rm -rf desktop/out
mkdir -p desktop/out
cp "$WORK"/out/*.exe desktop/out/
ls -lh desktop/out
