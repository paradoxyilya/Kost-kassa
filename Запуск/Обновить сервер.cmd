@echo off
rem Kassa: upload the last commit to the server, build and restart.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server-update.ps1"
