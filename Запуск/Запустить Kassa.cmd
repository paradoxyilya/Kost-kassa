@echo off
chcp 65001 >nul
title Kassa
rem Файл лежит в папке «Запуск» — переходим в корень проекта на уровень выше.
cd /d "%~dp0.."

rem Запуск Kassa одним файлом: база данных, освобождение портов, сервер, браузер.
rem Остановить — Ctrl+C в этом окне (или просто закрыть окно).

if exist "C:\kassa-node\node.exe" set "PATH=C:\kassa-node;%PATH%"
set "PG=C:\kassa-pg\pgsql\bin\pg_ctl.exe"
set "PGDATA=C:\kassa-pg\data"

echo.
echo  [1/3] База данных PostgreSQL
if not exist "%PG%" (
  echo        Не найден %PG%
  echo        Установите PostgreSQL в C:\kassa-pg или поправьте путь в start.cmd
  pause
  exit /b 1
)
"%PG%" -D "%PGDATA%" status >nul 2>&1
if errorlevel 1 (
  "%PG%" -D "%PGDATA%" -l C:\kassa-pg\pg.log -o "-p 5432 -c listen_addresses=localhost" start -w >nul
  if errorlevel 1 (
    echo        Не получилось запустить базу. Лог: C:\kassa-pg\pg.log
    pause
    exit /b 1
  )
  echo        запущена
) else (
  echo        уже работает
)

echo  [2/3] Освобождаем порты 3000 и 4000 от старых процессов
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000,4000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }"

echo  [3/3] Сервер: сайт http://localhost:3000, API http://localhost:4000/docs
echo        Браузер откроется сам, когда сайт будет готов. Остановить — Ctrl+C.
echo.

rem Ждём, пока сайт ответит, и открываем браузер (в фоне, не мешая логам).
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$ProgressPreference = 'SilentlyContinue'; for ($i = 0; $i -lt 90; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://localhost:4000/health | Out-Null; Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 http://localhost:3000/login | Out-Null; Start-Process 'http://localhost:3000'; break } catch { Start-Sleep 2 } }"

call pnpm.cmd dev
