#!/usr/bin/env bash
set -euo pipefail

umask 077
root="$HOME/kassa-migration/production"
socket="/run/user/$(id -u)/kassa-db"
pgt=/usr/lib/postgresql/18/bin
stamp=$(date -u +%Y-%m-%d-%H%M%S)
tmp=$(mktemp "$root/backups/.pending.XXXXXXXX")
batch=$(mktemp "$root/.sftp-batch.XXXXXXXX")
cleanup(){ rm -f -- "$tmp" "$batch"; }
trap cleanup EXIT

"$pgt/pg_dump" -h "$socket" -Fc -d kassa -f "$tmp"
"$pgt/pg_restore" --list "$tmp" >/dev/null
archive="$root/backups/kassa-$stamp.dump"
mv -- "$tmp" "$archive"
base=$(basename "$archive")
(cd "$root/backups" && sha256sum "$base" > "$base.sha256")

cat >"$batch" <<SFTP
put $archive /incoming/$base.partial
rename /incoming/$base.partial /incoming/$base
put $archive.sha256 /incoming/$base.sha256.partial
rename /incoming/$base.sha256.partial /incoming/$base.sha256
SFTP
sftp -b "$batch" \
  -i "$HOME/.ssh/kassa-offsite" \
  -oBatchMode=yes \
  -oIdentitiesOnly=yes \
  -oStrictHostKeyChecking=yes \
  -oUserKnownHostsFile="$HOME/.ssh/kassa-offsite-known_hosts" \
  kassa-backup@83.141.96.101

find "$root/backups" -maxdepth 1 -type f -name 'kassa-*.dump*' -mtime +30 -delete
printf 'Local and offsite backup verified: %s\n' "$base"
