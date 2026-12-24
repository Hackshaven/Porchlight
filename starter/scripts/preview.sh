#!/usr/bin/env bash
# Shows the site on your own computer, with a made-up database that nobody else can see.
#   scripts/preview.sh            the site at http://localhost:8787, the staff desk at /desk
#   scripts/preview.sh --check    only check the pack
# Needs git and Node 22.18 or newer. No Cloudflare account.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
# The Porchlight version this site runs is named in porchlight.ref.
# PORCHLIGHT_REF=main scripts/preview.sh tries the newest code instead.
ref="${PORCHLIGHT_REF:-$(tr -d '[:space:]' < "$here/porchlight.ref")}"

if [ ! -d "$here/app/.git" ]; then
  git clone --quiet https://github.com/hackshaven/porchlight.git "$here/app"
fi
git -C "$here/app" fetch --quiet origin "$ref"
git -C "$here/app" checkout --quiet FETCH_HEAD

cd "$here/app"
export PACK_DIR="$here/pack" WRANGLER_SEND_METRICS=false
npm ci --silent
npm run --silent pack
[ ! -f "$PACK_DIR/library.json" ] || node scripts/build-library.ts --hash > /dev/null
[ "${1:-}" != "--check" ] || exit 0

# The local copy of the records is kept in .wrangler/ beside this folder's wrangler.jsonc.
wrangler=(npx wrangler)
config=(--config "$here/wrangler.jsonc")
"${wrangler[@]}" d1 migrations apply DB --local "${config[@]}"
if [ -f "$PACK_DIR/library.json" ]; then
  sql="$(mktemp)"
  node scripts/build-library.ts --out "$sql"
  "${wrangler[@]}" d1 execute DB --local "${config[@]}" --file "$sql"
  rm -f "$sql"
fi
# On localhost only, the desk opens as this made-up person.
[ -f "$here/.dev.vars" ] || printf 'DEV_STAFF_EMAIL=you@example.org\nSTAFF_EMAILS=you@example.org\n' > "$here/.dev.vars"
# --local keeps everything here. The AI helper runs only at Cloudflare, so it shows passages and no answer.
"${wrangler[@]}" dev "${config[@]}" --local --local-upstream localhost:8787
