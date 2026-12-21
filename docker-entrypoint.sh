#!/bin/sh
# Budget Manager container entrypoint.
#   1. Make /data writable by PUID:PGID (Unraid convention: 99:100 = nobody:users)
#   2. Back up the database, then bring its schema up to date
#   3. Drop root and start the server
set -eu

DB_FILE="${DATABASE_URL#file:}"
DATA_DIR="$(dirname "$DB_FILE")"   # /data by default; backups live beside the DB
PUID="${PUID:-99}"
PGID="${PGID:-100}"
KEEP_BACKUPS="${KEEP_BACKUPS:-10}"

# Run a command as PUID:PGID when we're root; as-is if the container was
# started with --user already.
as_app() {
  if [ "$(id -u)" = "0" ]; then
    setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
  else
    "$@"
  fi
}

echo "Budget Manager ${APP_VERSION:-dev} starting"

mkdir -p "$DATA_DIR/backups"
if [ "$(id -u)" = "0" ]; then
  chown -R "$PUID:$PGID" "$DATA_DIR"
fi

if [ -z "${BETTER_AUTH_SECRET:-}" ]; then
  echo "ERROR: BETTER_AUTH_SECRET is not set. Generate one with: openssl rand -hex 32" >&2
  exit 1
fi

# ── Back up before touching the schema ───────────────────────────────────────
# A new image can change the schema; this is the undo button.
if [ -s "$DB_FILE" ]; then
  stamp=$(date +%Y%m%d-%H%M%S)
  as_app cp "$DB_FILE" "$DATA_DIR/backups/budget-$stamp-${APP_VERSION:-dev}.db"
  # keep the newest $KEEP_BACKUPS
  ls -1t "$DATA_DIR"/backups/budget-*.db 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" | xargs -r rm -f
  echo "Backed up database to backups/budget-$stamp-${APP_VERSION:-dev}.db"
fi

# ── Schema ───────────────────────────────────────────────────────────────────
# The project evolves its schema with `prisma db push` (no migration files).
# Without --accept-data-loss Prisma refuses any change that would drop data,
# so a risky schema change stops the container here instead of silently
# deleting rows. Restore from /data/backups if you ever need to roll back.
echo "Applying database schema..."
if ! as_app node backend/node_modules/prisma/build/index.js db push \
      --skip-generate --schema backend/prisma/schema.prisma; then
  echo "ERROR: schema update failed — the database was NOT changed beyond the backup above." >&2
  echo "       If Prisma reported possible data loss, run the previous image tag and ask for a migration." >&2
  exit 1
fi

echo "Starting server on port ${PORT:-3000}"
if [ "$(id -u)" = "0" ]; then
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi
exec "$@"
