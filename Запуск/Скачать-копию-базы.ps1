# скачивает свежую копию базы с сервера в папку Запуск\backups.
# копии на сервере делаются каждую ночь в 03:30 и хранятся 14 дней.
# запуск: правой кнопкой -> "Выполнить с помощью PowerShell"
$ErrorActionPreference = "Stop"
$key = Join-Path $env:USERPROFILE ".ssh\kassa_vps"
$server = "root@83.141.96.101"
$dest = Join-Path $PSScriptRoot "backups"
New-Item -ItemType Directory -Force $dest | Out-Null

$latest = (ssh -i $key -o BatchMode=yes $server "ls -t /opt/kassa/backups/kassa-*.dump | head -1").Trim()
if (-not $latest) { throw "На сервере пока нет копий" }
scp -i $key -o BatchMode=yes "${server}:$latest" $dest
$file = Join-Path $dest (Split-Path $latest -Leaf)
Write-Host "Готово: $file ($([math]::Round((Get-Item $file).Length / 1KB)) КБ)"
Write-Host "Храните копии в надёжном месте: внутри все данные компаний."
