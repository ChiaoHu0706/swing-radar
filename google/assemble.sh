#!/usr/bin/env bash
# Builds react/ into dist/ for Firebase Hosting. firebase.json runs this before every deploy and Firebase passes the project ID.
# The packages (about 60,000 small files) go to a temporary folder, not into the project, and are reused the next time.
set -euo pipefail
cd "$(dirname "$0")/.."
export CI=true GENERATE_SOURCEMAP=false REACT_APP_FIREBASE_PROJECT="${GCLOUD_PROJECT:?is not set: run firebase deploy, or put the project ID in front of this command}"
WORK="${TMPDIR:-/tmp}/swing-radar-react"
mkdir -p "$WORK"
rm -rf "$WORK/src" "$WORK/public" "$WORK/build"
cp -r react/src react/public react/package.json react/yarn.lock "$WORK/"
(
  cd "$WORK"
  npx --yes yarn@1.22.22 install --frozen-lockfile --ignore-scripts --non-interactive --silent
  npx --yes yarn@1.22.22 --silent build
)
rm -rf dist
cp -r "$WORK/build" dist
echo "dist: $(find dist -type f | wc -l) files"
