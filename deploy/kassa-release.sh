#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

archive=${1:?archive required}
revision=${2:?revision required}
[[ $archive =~ ^/root/kassa-upload-[a-f0-9]{32}\.tar\.gz$ && $revision =~ ^[a-f0-9]{40}$ ]]
test -s "$archive"

exec 9>/run/lock/kassa-release.lock
flock -n 9
root=/opt/kassa
live="$root/app"
previous="$root/app-before-$(date -u +%Y%m%d%H%M%S)-${revision:0:7}"
stage=$(mktemp -d "$root/release-${revision:0:7}.XXXXXXXX")
vhost=/etc/nginx/sites-enabled/kassa
test -f "$vhost"
test ! -e "$previous"

tar -xzf "$archive" -C "$stage"
install -m 0600 "$live/apps/api/.env" "$stage/apps/api/.env"
install -m 0600 "$live/apps/web/.env.production.local" "$stage/apps/web/.env.production.local"
chown -R kassa:kassa "$stage"
sudo -u kassa -H bash -s -- "$stage" <<'BUILD'
set -euo pipefail
cd "$1"
export CI=true NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1536
nice -n 10 pnpm install --frozen-lockfile --filter "@kassa/api..." --filter "@kassa/web..."
nice -n 10 pnpm --filter @kassa/api exec prisma generate
nice -n 10 pnpm -r --filter "@kassa/api..." --filter "@kassa/web..." run build
cd apps/api
pnpm exec prisma migrate status
BUILD
test -s "$stage/apps/api/dist/main.js"
test -s "$stage/apps/web/.next/BUILD_ID"

backup=$(mktemp -d /root/kassa-release-${revision:0:7}.XXXXXXXX)
cp -a "$vhost" "$backup/vhost"
for config in kassa-proxy.conf kassa-headers.conf; do
  cp -a "/etc/nginx/$config" "$backup/$config"
done
runuser -u postgres -- pg_dump -Fc --dbname kassa >"$backup/pre-release.dump"
pg_restore --list "$backup/pre-release.dump" >/dev/null

rollback() {
  rc=$?
  trap - EXIT
  if (( rc != 0 )); then
    set +e
    echo "Release failed. Restoring the previous configuration and application." >&2
    if [[ -d "$previous" ]]; then
      systemctl stop kassa-api kassa-web
      if [[ -d "$live" ]]; then mv "$live" "$stage"; fi
      mv "$previous" "$live"
    fi
    install -m 0644 "$backup/vhost" "$vhost"
    for config in kassa-proxy.conf kassa-headers.conf; do
      install -m 0644 "$backup/$config" "/etc/nginx/$config"
    done
    nginx -t && systemctl reload nginx
    systemctl start kassa-api kassa-web
  fi
  exit "$rc"
}
trap rollback EXIT

for config in kassa-proxy.conf kassa-headers.conf; do
  install -m 0644 "$stage/deploy/nginx/$config" "/etc/nginx/$config"
done
install -m 0644 "$stage/deploy/nginx/kassa-kz.site.conf" "$vhost"
nginx -t
systemctl stop kassa-api kassa-web
mv "$live" "$previous"
mv "$stage" "$live"
systemctl start kassa-api kassa-web

ready=0
for ((attempt=0; attempt<35; attempt++)); do
  if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" -eq 1
systemctl reload nginx
systemctl is-active nginx kassa-api kassa-web

https() {
  curl --silent --show-error --noproxy '*' --resolve kassa-kz.site:443:127.0.0.1 --max-time 10 "$@"
}
for url in / /login /register /api/health /api/plans /robots.txt /sitemap.xml; do
  [[ $(https -o /dev/null -w '%{http_code}' "https://kassa-kz.site$url") == 200 ]]
done
for url in /api/docs /api/docs/openapi.json /api/docs/openapi.yaml; do
  status=$(https -o /dev/null -w '%{http_code}' "https://kassa-kz.site$url")
  [[ $status == 401 || $status == 404 ]]
done
https -D "$backup/login.headers" -o /dev/null https://kassa-kz.site/login
grep -qi '^Content-Security-Policy:' "$backup/login.headers"
grep -qi '^Strict-Transport-Security:' "$backup/login.headers"
[[ $(https --head -o /dev/null -w '%{http_code}' https://kassa-kz.site/download/kassa.apk) == 200 ]]
printf '%s\n' "$revision" >"$live/.release-commit"
rm -f -- "$archive"
printf 'Release %s is healthy. Previous build: %s\n' "$revision" "$previous"
