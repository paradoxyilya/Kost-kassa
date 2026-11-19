@echo off
rem Kassa: install on a clean Windows 10/11 and start. All logic and messages are in install.ps1.
rem This file is ASCII on purpose: cmd.exe misreads non-Latin text in .cmd files.
rem Install only, without starting: add -NoStart
title Kassa
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
if errorlevel 1 (
  echo.
  pause
  exit /b 1
)
