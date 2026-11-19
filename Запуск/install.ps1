# Установка и запуск Kassa на чистом Windows 10/11 (x64).
# Запускается из «Установить и запустить Kassa.cmd». Повторный запуск безопасен: готовые шаги пропускаются.
#
# Что ставится (без прав администратора, ничего не меняется в системе):
#   C:\kassa-node  — Node.js 22 (портативный) и pnpm
#   C:\kassa-pg    — PostgreSQL 16 (портативный), база в C:\kassa-pg\data, пользователь kassa / kassa
# Единственное, что может попросить права администратора, — Microsoft Visual C++ Redistributable,
# если его нет в системе (он нужен PostgreSQL). Windows покажет запрос; без него база не запустится.
#
# Параметры: -NoStart — только установить, не запускать.

param([switch]$NoStart)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$NodeVersion = "22.23.5"
$PgVersion = "16.11-1"
# Папки можно переопределить переменными KASSA_NODE_DIR и KASSA_PG_DIR (например, для проверки установки).
$NodeDir = if ($env:KASSA_NODE_DIR) { $env:KASSA_NODE_DIR } else { "C:\kassa-node" }
$PgRoot = if ($env:KASSA_PG_DIR) { $env:KASSA_PG_DIR } else { "C:\kassa-pg" }
$PgBin = Join-Path $PgRoot "pgsql\bin"
$PgData = Join-Path $PgRoot "data"
$PgLog = Join-Path $PgRoot "pg.log"
$Root = Split-Path -Parent $PSScriptRoot
$Utf8 = New-Object System.Text.UTF8Encoding $false

function Step($n, $text) { Write-Host ""; Write-Host " [$n/7] $text" -ForegroundColor Cyan }
function Info($text) { Write-Host "       $text" }
function Fail($text) {
  Write-Host ""
  Write-Host " ОШИБКА: $text" -ForegroundColor Red
  Write-Host " Исправьте причину и запустите установку ещё раз: готовые шаги повторно не выполняются." -ForegroundColor Yellow
  exit 1
}
function Run($exe, [string[]]$argList, $what, [int[]]$OkCodes = @(0)) {
  $ErrorActionPreference = "Continue"  # в Windows PowerShell вывод программы в stderr иначе считается ошибкой
  & $exe @argList
  if ($OkCodes -notcontains $LASTEXITCODE) { Fail "$what (код $LASTEXITCODE)" }
}
# Запуск программы без вывода; возвращает код выхода.
function Quiet($exe, [string[]]$argList) {
  $ErrorActionPreference = "Continue"
  & $exe @argList *> $null
  return $LASTEXITCODE
}
# Запуск программы; возвращает её вывод (stdout).
function Capture($exe, [string[]]$argList) {
  $ErrorActionPreference = "Continue"
  $out = & $exe @argList 2> $null
  return @{ Code = $LASTEXITCODE; Out = "$out".Trim() }
}
function Download($url, $file) {
  if ([IO.File]::Exists($file) -and (New-Object IO.FileInfo $file).Length -gt 0) { Info "уже скачан: $(Split-Path $file -Leaf)"; return }
  Info "Скачиваю $url"
  $ErrorActionPreference = "Continue"
  $curl = Join-Path $env:SystemRoot "System32\curl.exe"
  if (Test-Path $curl) {
    & $curl -L --fail --retry 3 --progress-bar -o $file $url
    if ($LASTEXITCODE -ne 0) { Fail "не удалось скачать $url — проверьте интернет" }
  } else {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $file
  }
}
# Распаковка средствами .NET: tar.exe есть не во всех сборках Windows, а Expand-Archive медленный
# и ломается на коротких путях вида C:\Users\5B3C~1\... (так Windows пишет TEMP при русском имени пользователя).
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Extract($zip, $dest) {
  [IO.Directory]::CreateDirectory($dest) | Out-Null
  try { [IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest) }
  catch { [IO.File]::Delete($zip); Fail "архив повреждён или скачан не полностью (${zip}): $($_.Exception.Message). Он удалён — запустите установку ещё раз, он скачается заново." }
}
# Короткий путь (8.3) → полный, чтобы командлеты PowerShell с ним работали.
Add-Type -Namespace Kassa -Name Native -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern uint GetLongPathName(string s, System.Text.StringBuilder b, uint n);'
function LongPath($p) {
  $sb = New-Object System.Text.StringBuilder 1024
  if ([Kassa.Native]::GetLongPathName($p, $sb, 1024) -gt 0) { return $sb.ToString() } else { return $p }
}
function PortBusy($port) {
  try { return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop) } catch { return $false }
}

$Tmp = Join-Path (LongPath $env:TEMP) "kassa-setup"
[IO.Directory]::CreateDirectory($Tmp) | Out-Null
$NodeDir = Join-Path (LongPath (Split-Path $NodeDir)) (Split-Path $NodeDir -Leaf)
$PgRoot = Join-Path (LongPath (Split-Path $PgRoot)) (Split-Path $PgRoot -Leaf)
$PgBin = Join-Path $PgRoot "pgsql\bin"
$PgData = Join-Path $PgRoot "data"
$PgLog = Join-Path $PgRoot "pg.log"

Write-Host ""
Write-Host " Kassa — установка и запуск" -ForegroundColor Green
Write-Host " Проект: $Root"

if (-not [Environment]::Is64BitOperatingSystem) { Fail "нужна 64-битная Windows" }

# ───────────── 1. Node.js ─────────────
Step 1 "Node.js $NodeVersion"
$nodeExe = Join-Path $NodeDir "node.exe"
$haveNode = (Test-Path $nodeExe) -and ((Capture $nodeExe @("-v")).Out -eq "v$NodeVersion")
if ($haveNode) {
  Info "уже установлен в $NodeDir"
} else {
  $name = "node-v$NodeVersion-win-x64"
  $zip = Join-Path $tmp "$name.zip"
  Download "https://nodejs.org/dist/v$NodeVersion/$name.zip" $zip
  # Проверка целостности по официальному списку контрольных сумм.
  $sums = (Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/v$NodeVersion/SHASUMS256.txt").Content
  $expected = ($sums -split "`n" | Where-Object { $_ -match " $name\.zip$" }) -replace "\s.*$", ""
  $actual = (Get-FileHash -Algorithm SHA256 $zip).Hash.ToLower()
  if (-not $expected -or $expected.Trim() -ne $actual) { Fail "контрольная сумма Node.js не совпала — файл повреждён, запустите ещё раз" }
  if (Test-Path -LiteralPath $NodeDir) { [IO.Directory]::Delete($NodeDir, $true) }
  $unpacked = Join-Path $tmp $name
  if (Test-Path -LiteralPath $unpacked) { [IO.Directory]::Delete($unpacked, $true) }
  Extract $zip $tmp
  # .NET вместо Move-Item: путь к TEMP бывает коротким (C:\Users\5B3C~1\...), Move-Item на нём ломается.
  # Копирование, а не перенос: TEMP и C:\ могут быть на разных дисках.
  New-Item -ItemType Directory -Force $NodeDir | Out-Null
  Run "robocopy.exe" @($unpacked, $NodeDir, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP") "не удалось скопировать Node.js" -OkCodes 0, 1
  [IO.Directory]::Delete($unpacked, $true)
  [IO.File]::Delete($zip)
  Info "установлен в $NodeDir"
}
$env:Path = "$NodeDir;$env:Path"

# pnpm через corepack (версия берётся из package.json → packageManager).
$env:COREPACK_ENABLE_DOWNLOAD_PROMPT = "0"
if (-not (Test-Path (Join-Path $NodeDir "pnpm.cmd"))) {
  Run (Join-Path $NodeDir "corepack.cmd") @("enable", "pnpm", "--install-directory", $NodeDir) "не удалось включить pnpm"
}
Push-Location $Root
$pnpmVer = Capture (Join-Path $NodeDir "pnpm.cmd") @("-v")
Pop-Location
if ($pnpmVer.Code -ne 0) { Fail "pnpm не запускается" }
Info "pnpm $($pnpmVer.Out)"

# ───────────── 2. PostgreSQL ─────────────
Step 2 "PostgreSQL $PgVersion"
$pgCtl = Join-Path $PgBin "pg_ctl.exe"
$pgDone = Join-Path $PgRoot "pgsql\.kassa-installed"  # метка: распаковка дошла до конца
if ($PgRoot -match "[^\x00-\x7F]") { Fail "PostgreSQL не работает с русскими буквами в пути ($PgRoot). Укажите папку латиницей." }
# Установка без метки (поставлена раньше вручную): считаем целой, если на месте ключевые файлы.
if (-not (Test-Path -LiteralPath $pgDone) -and (@("pgsql\bin\pg_ctl.exe", "pgsql\bin\initdb.exe", "pgsql\share\postgres.bki", "pgsql\lib\plpgsql.dll") | Where-Object { -not (Test-Path -LiteralPath (Join-Path $PgRoot $_)) }).Count -eq 0) {
  [IO.File]::WriteAllText($pgDone, "existing")
}
if (Test-Path -LiteralPath $pgDone) {
  Info "уже установлен в $PgRoot"
} else {
  $zip = Join-Path $tmp "postgresql-$PgVersion.zip"
  Info "это около 320 МБ, подождите"
  Download "https://get.enterprisedb.com/postgresql/postgresql-$PgVersion-windows-x64-binaries.zip" $zip
  Info "распаковываю"
  $pgsqlDir = Join-Path $PgRoot "pgsql"
  if (Test-Path -LiteralPath $pgsqlDir) { [IO.Directory]::Delete($pgsqlDir, $true) }  # остаток прерванной распаковки
  Extract $zip $PgRoot
  [IO.File]::WriteAllText($pgDone, $PgVersion)
  [IO.File]::Delete($zip)
  Info "установлен в $PgRoot"
}

# PostgreSQL нужен Microsoft Visual C++ Redistributable. Проверяем по файлам, а не запуском:
# без библиотек Windows показала бы окно об ошибке, которое остановило бы установку.
$sys = Join-Path $env:SystemRoot "System32"
$vcOk = (Test-Path "$sys\vcruntime140.dll") -and (Test-Path "$sys\vcruntime140_1.dll") -and (Test-Path "$sys\msvcp140.dll")
if (-not $vcOk) {
  Info "не хватает Microsoft Visual C++ Redistributable — ставлю (Windows может спросить разрешение)"
  $vc = Join-Path $Tmp "vc_redist.x64.exe"
  New-Item -ItemType Directory -Force (Split-Path $vc) | Out-Null
  Download "https://aka.ms/vs/17/release/vc_redist.x64.exe" $vc
  $p = Start-Process -FilePath $vc -ArgumentList "/install", "/quiet", "/norestart" -Verb RunAs -Wait -PassThru
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010 -and $p.ExitCode -ne 1638) { Fail "Visual C++ Redistributable не установился (код $($p.ExitCode))" }
}
if ((Quiet (Join-Path $PgBin "postgres.exe") @("-V")) -ne 0) { Fail "PostgreSQL не запускается. Перезагрузите компьютер и запустите установку ещё раз." }

# ───────────── 3. База данных ─────────────
Step 3 "База данных"
$apiEnv = Join-Path $Root "apps\api\.env"
$port = 5432
if (Test-Path $apiEnv) {
  $m = [regex]::Match([IO.File]::ReadAllText($apiEnv, $Utf8), '(?m)^DATABASE_URL="?postgresql://[^@]+@[^:/]+:(\d+)/')
  if ($m.Success) { $port = [int]$m.Groups[1].Value }
}

if (-not (Test-Path (Join-Path $PgData "PG_VERSION"))) {
  $pw = Join-Path $Tmp "pw.txt"
  [IO.File]::WriteAllText($pw, "kassa", $Utf8)
  Run (Join-Path $PgBin "initdb.exe") @("-D", $PgData, "-U", "kassa", "--pwfile=$pw", "-A", "scram-sha-256", "-E", "UTF8", "--locale=C") "не удалось создать базу (initdb)"
  [IO.File]::Delete($pw)
  Info "кластер создан в $PgData"
}

if ((Quiet $pgCtl @("-D", $PgData, "status")) -ne 0) {
  if (PortBusy $port) {
    if (Test-Path $apiEnv) { Fail "порт $port занят другой программой, а в apps\api\.env указан именно он. Освободите порт или поправьте DATABASE_URL." }
    $port = 5433
    if (PortBusy $port) { Fail "порты 5432 и 5433 заняты — остановите другой PostgreSQL" }
    Info "порт 5432 занят другой программой — база Kassa будет на порту $port"
  }
  Run $pgCtl @("-D", $PgData, "-l", $PgLog, "-o", "-p $port -c listen_addresses=localhost", "start", "-w") "база не запустилась, смотрите $PgLog"
  Info "запущена на порту $port"
} else {
  Info "уже работает"
}

$env:PGPASSWORD = "kassa"
$psql = Join-Path $PgBin "psql.exe"
foreach ($db in "kassa", "kassa_test") {
  $exists = Capture $psql @("-h", "localhost", "-p", "$port", "-U", "kassa", "-d", "postgres", "-tAc", "select 1 from pg_database where datname = '$db'")
  if ($exists.Code -ne 0) { Fail "не удалось подключиться к базе на порту $port (пользователь kassa, пароль kassa)" }
  if ($exists.Out -ne "1") {
    Run (Join-Path $PgBin "createdb.exe") @("-h", "localhost", "-p", "$port", "-U", "kassa", $db) "не удалось создать базу $db"
    Info "создана база $db"
  }
}

# ───────────── 4. Настройки (.env) ─────────────
Step 4 "Настройки"
if (Test-Path $apiEnv) {
  Info "apps\api\.env уже есть — не трогаю"
} else {
  $text = [IO.File]::ReadAllText((Join-Path $Root "apps\api\.env.example"), $Utf8)
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = -join ($bytes | ForEach-Object { $_.ToString("x2") })
  $text = $text -replace '(?m)^DATABASE_URL=.*$', "DATABASE_URL=`"postgresql://kassa:kassa@localhost:$port/kassa?schema=public`""
  $text = $text -replace '(?m)^REDIS_URL=', '# REDIS_URL='
  $text = $text -replace '(?m)^APP_SECRET=.*$', "APP_SECRET=`"$secret`""
  # Почта не настроена: коды входа видны на странице http://localhost:3000/dev/mail (только на этом компьютере).
  $text = $text -replace '(?m)^SMTP_URL=.*$', 'SMTP_URL=""'
  $text = $text -replace '(?m)^DEV_MAILBOX=.*$', 'DEV_MAILBOX="true"'
  [IO.File]::WriteAllText($apiEnv, $text, $Utf8)
  Info "создан apps\api\.env (случайный APP_SECRET, тестовый почтовый ящик включён)"
}
$webEnv = Join-Path $Root "apps\web\.env.local"
if (Test-Path $webEnv) {
  Info "apps\web\.env.local уже есть — не трогаю"
} else {
  $text = [IO.File]::ReadAllText((Join-Path $Root "apps\web\.env.example"), $Utf8)
  $text = $text -replace '(?m)^NEXT_PUBLIC_DEV_MAILBOX=.*$', 'NEXT_PUBLIC_DEV_MAILBOX="true"'
  [IO.File]::WriteAllText($webEnv, $text, $Utf8)
  Info "создан apps\web\.env.local"
}

# ───────────── 5. Зависимости ─────────────
Step 5 "Библиотеки проекта (pnpm install)"
Push-Location $Root
try {
  Run "pnpm.cmd" @("install", "--frozen-lockfile") "pnpm install не прошёл"
} finally { Pop-Location }

# ───────────── 6. Схема базы ─────────────
Step 6 "Схема базы (Prisma)"
Push-Location (Join-Path $Root "apps\api")
try {
  Run "pnpm.cmd" @("exec", "prisma", "generate") "prisma generate не прошёл"
  Run "node" @("--env-file=.env", "node_modules/prisma/build/index.js", "migrate", "deploy") "миграции базы не применились"
} finally { Pop-Location }

if ($NoStart) {
  Write-Host ""
  Write-Host " Установка завершена. Запуск: «Запуск\Установить и запустить Kassa.cmd»." -ForegroundColor Green
  exit 0
}

# ───────────── 7. Запуск ─────────────
Step 7 "Запуск: сайт http://localhost:3000, API http://localhost:4000/docs"
# Освобождаем порты от старых запусков Kassa (только процессы node).
Get-NetTCPConnection -LocalPort 3000, 4000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
  if ($p -and $p.ProcessName -eq "node") { Stop-Process -Id $p.Id -Force }
}
Info "Браузер откроется сам, когда сайт будет готов (первый раз — до пары минут)."
Info "Коды входа и регистрации: http://localhost:3000/dev/mail"
Info "Остановить — Ctrl+C или закрыть окно."
Write-Host ""

Start-Process powershell -WindowStyle Hidden -ArgumentList "-NoProfile", "-Command", "`$ProgressPreference='SilentlyContinue'; for (`$i = 0; `$i -lt 150; `$i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://localhost:4000/health | Out-Null; Invoke-WebRequest -UseBasicParsing -TimeoutSec 180 http://localhost:3000/login | Out-Null; Start-Process 'http://localhost:3000'; break } catch { Start-Sleep 2 } }"

Push-Location $Root
try { & pnpm.cmd dev } finally { Pop-Location }
