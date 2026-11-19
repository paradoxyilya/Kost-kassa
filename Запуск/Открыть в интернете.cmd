@echo off
chcp 65001 >nul
title Kassa - доступ из интернета
rem Публикует запущенный сайт Kassa (http://localhost:3000) в интернет через бесплатный туннель Cloudflare.
rem Сначала запустите «Запустить Kassa.cmd», затем этот файл. Остановить — закрыть окно.

set "CF=C:\kassa-tunnel\cloudflared.exe"
if not exist "%CF%" (
  echo  Скачиваем cloudflared с github.com/cloudflare/cloudflared ...
  if not exist "C:\kassa-tunnel" mkdir "C:\kassa-tunnel"
  curl.exe -sSL --fail -o "%CF%" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
  if errorlevel 1 (
    echo  Не удалось скачать cloudflared. Проверьте интернет.
    pause
    exit /b 1
  )
)

echo.
echo  Ждём, пока сайт на этом компьютере ответит...
powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; for ($i=0; $i -lt 120; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 http://localhost:3000/login | Out-Null; exit 0 } catch { Start-Sleep 2 } }; exit 1"
if errorlevel 1 (
  echo  Сайт не запущен. Сначала откройте «Запустить Kassa.cmd».
  pause
  exit /b 1
)

echo.
echo  Сейчас ниже появится адрес вида https://....trycloudflare.com
echo  Это ссылка на ваш сайт в интернете. Работает, пока открыто это окно и включён компьютер.
echo  При каждом запуске адрес новый.
echo.
"%CF%" tunnel --no-autoupdate --url http://localhost:3000
pause
