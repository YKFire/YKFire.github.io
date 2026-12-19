#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

JEKYLL_ENV=production bundle exec jekyll build
python3 tools/check_site.py
