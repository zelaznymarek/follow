#!/bin/sh
# Generates src/lib/database.types.ts from the local Supabase database, which is built from
# supabase/migrations/ (the CLI targets the local stack by default). Start it, or run
# `npx supabase db reset` after changing a migration. From the repo root:
#   sh scripts/gen-types.sh           writes the file
#   sh scripts/gen-types.sh --check   changes nothing, fails if the file does not match the migrations
# It is not an npm script on purpose: package.json "scripts" are part of the EAS runtime fingerprint,
# so adding one changes the runtime and blocks OTA updates to installed builds.
set -eu

types=src/lib/database.types.ts
mode="${1:-}"
case "$mode" in
  '' | --check) ;;
  *)
    echo "usage: sh scripts/gen-types.sh [--check]" >&2
    exit 2
    ;;
esac

raw=$(mktemp "${TMPDIR:-/tmp}/database.types.XXXXXX")
tmp=$(mktemp "${TMPDIR:-/tmp}/database.types.XXXXXX")
trap 'rm -f "$raw" "$tmp"' EXIT

npx supabase gen types typescript --schema public > "$raw"
# The CLI's output is unformatted. The path only picks the language and the project's Biome settings;
# the real file is excluded in biome.json, so naming it here would skip formatting.
npx biome format --stdin-file-path=src/lib/generated-types.ts < "$raw" > "$tmp"
if ! grep -q '^export type Database' "$tmp"; then
  echo "gen-types: the generated output has no Database type; $types was not changed." >&2
  exit 1
fi

if [ "$mode" = --check ]; then
  if ! diff -u "$types" "$tmp"; then
    echo "gen-types: $types does not match the migrations. Run: sh scripts/gen-types.sh" >&2
    exit 1
  fi
else
  cat "$tmp" > "$types"
fi
