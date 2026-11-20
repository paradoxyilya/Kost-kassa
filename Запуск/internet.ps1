# Публикует запущенный сайт Kassa (http://localhost:3000) в интернет через бесплатный туннель Cloudflare.
# Запускается из «Открыть в интернете.cmd». Остановить — закрыть окно.
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Kassa - доступ из интернета'
$cf = 'C:\kassa-tunnel\cloudflared.exe'

function Fail($text) {
  Write-Host ''
  Write-Host "  $text" -ForegroundColor Red
  Write-Host ''
  Read-Host '  Нажмите Enter, чтобы закрыть'
  exit 1
}

if (-not (Test-Path $cf)) {
  Write-Host '  Скачиваем cloudflared с github.com/cloudflare/cloudflared ...'
  New-Item -ItemType Directory -Force 'C:\kassa-tunnel' | Out-Null
  & curl.exe -sSL --fail -o $cf 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
  if ($LASTEXITCODE -ne 0) { Fail 'Не удалось скачать cloudflared. Проверьте интернет.' }
}

Write-Host ''
Write-Host '  Проверяем, что сайт Kassa запущен на этом компьютере...'
$ok = $false
for ($i = 0; $i -lt 60; $i++) {
  try { Invoke-WebRequest 'http://localhost:3000/login' -UseBasicParsing -TimeoutSec 60 | Out-Null; $ok = $true; break } catch { Start-Sleep 2 }
}
if (-not $ok) { Fail 'Сайт не запущен. Сначала откройте «Запустить Kassa.cmd» и дождитесь браузера.' }

# Старый туннель из прошлого запуска мешать не должен.
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

$log = Join-Path $env:TEMP 'kassa-tunnel.log'
Remove-Item $log -ErrorAction SilentlyContinue
Write-Host '  Открываем туннель в интернет (до 30 секунд)...'
$p = Start-Process -FilePath $cf -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://localhost:3000', '--logfile', $log -WindowStyle Hidden -PassThru

$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep 1
  if ($p.HasExited) { break }
  if (Test-Path $log) {
    $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value }
  }
}
if (-not $url) { Fail "Туннель не открылся. Подробности в журнале: $log" }

# Ждём, пока адрес станет доступен из интернета (DNS обновляется не сразу).
for ($i = 0; $i -lt 30; $i++) {
  try { Invoke-WebRequest "$url/login" -UseBasicParsing -TimeoutSec 15 | Out-Null; break } catch { Start-Sleep 2 }
}
try { Set-Clipboard -Value $url } catch {}

Clear-Host
Write-Host ''
Write-Host '  ================================================================' -ForegroundColor Green
Write-Host '   Kassa доступна в интернете по ссылке:' -ForegroundColor Green
Write-Host ''
Write-Host "     $url" -ForegroundColor Yellow
Write-Host ''
Write-Host '   Ссылка уже скопирована — вставьте её (Ctrl+V) в сообщение или' -ForegroundColor Green
Write-Host '   в поле «Адрес сервера» мобильного приложения.' -ForegroundColor Green
Write-Host '  ================================================================' -ForegroundColor Green
Write-Host ''
Write-Host '  Работает, пока открыто это окно и включён компьютер.'
Write-Host '  При следующем запуске адрес будет другим.'
Write-Host ''
Start-Process $url
Wait-Process -Id $p.Id
Fail 'Туннель остановился. Запустите «Открыть в интернете.cmd» ещё раз.'
