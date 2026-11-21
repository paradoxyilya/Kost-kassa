# заливает текущую версию (последний коммит) на сервер, собирает и перезапускает.
# запуск: "Обновить сервер.cmd". нужен ключ %USERPROFILE%\.ssh\kassa_vps
$ErrorActionPreference = 'Stop'
$server = 'root@83.141.96.101'
$key = "$env:USERPROFILE\.ssh\kassa_vps"
$root = Split-Path $PSScriptRoot -Parent
$env:PATH = "C:\kassa-git\git\cmd;$env:PATH"

Write-Host 'Упаковываю код (последний коммит)...'
$tar = Join-Path $env:TEMP 'kassa-src.tar.gz'
git -C $root archive --format=tar.gz -o $tar HEAD
scp -i $key -q $tar "${server}:/root/kassa-src.tar.gz"

Write-Host 'Собираю на сервере, минут 5...'
$remote = @'
set -e
cd /opt/kassa
rm -rf app.new && mkdir app.new && tar xzf /root/kassa-src.tar.gz -C app.new
cp app/apps/api/.env app.new/apps/api/.env
cp app/apps/web/.env.production.local app.new/apps/web/.env.production.local
chown -R kassa:kassa app.new
sudo -u kassa -H bash -lc 'cd /opt/kassa/app.new && export CI=true NEXT_TELEMETRY_DISABLED=1 && pnpm install --frozen-lockfile --filter "@kassa/api..." --filter "@kassa/web..." && pnpm --filter @kassa/api exec prisma generate && NODE_OPTIONS=--max-old-space-size=1536 pnpm -r --filter "@kassa/api..." --filter "@kassa/web..." run build'
sudo -u kassa -H bash -lc 'cd /opt/kassa/app.new/apps/api && set -a && . ./.env && set +a && npx prisma migrate deploy'
rm -rf app.old && mv app app.old && mv app.new app
systemctl restart kassa-api kassa-web
sleep 8
systemctl is-active kassa-api kassa-web
'@
$remote -replace "`r", '' | ssh -i $key $server 'tr -d ''\r'' | bash -s'
if ($LASTEXITCODE -ne 0) { Write-Host 'Что-то пошло не так, старая версия осталась работать.' -ForegroundColor Red }
else { Write-Host 'Готово: https://kassa-kz.site' -ForegroundColor Green }
Read-Host 'Enter чтобы закрыть'
