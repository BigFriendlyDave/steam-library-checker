#!/usr/bin/env bash
# Builds dist/steam-library-checker.zip containing only what Chrome needs.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/steam-library-checker.zip
zip -qr dist/steam-library-checker.zip manifest.json src icons README.md
echo "dist/steam-library-checker.zip"
