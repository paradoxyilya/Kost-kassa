param([switch]$Tunnel)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$NodeDir = if ($env:KASSA_NODE_DIR) { $env:KASSA_NODE_DIR } else { 'C:\kassa-node' }
if (Test-Path (Join-Path $NodeDir 'node.exe')) { $env:Path = "$NodeDir;$env:Path" }
Set-Location (Split-Path -Parent $PSScriptRoot)
try {
  $Pnpm = (Get-Command pnpm.cmd -ErrorAction Stop).Source
  Write-Host 'Kassa на телефоне — установите Expo Go из App Store или Google Play.' -ForegroundColor Cyan
  Write-Host 'iPhone: наведите камеру на QR. Android: Expo Go > Scan QR code.'
  Write-Host 'Введите адрес сайта Kassa (IP компьютера:3000 или HTTPS-туннель сайта).'
  Write-Host 'Телефон и компьютер должны быть в одной Wi-Fi сети. Оставьте это окно открытым.'
  if (!(Test-Path 'apps/mobile/node_modules/expo')) {
    & $Pnpm install
    if ($LASTEXITCODE -ne 0) { throw 'Не удалось установить зависимости.' }
  }
  Write-Host 'Для iPhone войдите в ОДИН И ТОТ ЖЕ бесплатный аккаунт Expo на компьютере и в Expo Go.' -ForegroundColor Cyan
  Write-Host 'Это аккаунт Expo, не логин от кассы Kassa. Проверяю вход на компьютере...'
  & $Pnpm --filter '@kassa/mobile' exec expo whoami
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'Сейчас Expo запросит вход. Введите данные аккаунта непосредственно в этом окне.'
    & $Pnpm --filter '@kassa/mobile' exec expo login
    if ($LASTEXITCODE -ne 0) { throw 'Вход в Expo не завершён. Проверьте интернет и аккаунт, затем повторите запуск.' }
  }
  Write-Host 'На телефоне откройте Expo Go > значок профиля и войдите в тот же аккаунт, затем сканируйте QR.'
  & $Pnpm --filter '@kassa/shared' build
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось собрать общий пакет.' }
  & $Pnpm --filter '@kassa/i18n' build
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось собрать словари.' }
  $Mode = if ($Tunnel) { '--tunnel' } else { '--lan' }
  & $Pnpm --filter '@kassa/mobile' start $Mode
  if ($LASTEXITCODE -ne 0) { throw 'Expo завершился с ошибкой. Проверьте сообщения выше.' }
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  Write-Host 'Если команда pnpm не найдена: сначала запустите установщик Kassa из папки Запуск (Node.js 22 и pnpm 10).'
  exit 1
}
