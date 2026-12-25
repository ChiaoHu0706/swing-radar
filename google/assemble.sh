#!/usr/bin/env bash
# Puts the files for Firebase Hosting together in dist/: the shell from google/web and the page from site/.
# firebase.json runs this before every deploy.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist
mkdir dist
cp google/web/* dist/
cp site/*.js site/style.css site/params.json dist/
cp site/index.html dist/page.html
echo "dist: $(ls dist | wc -l) files"
