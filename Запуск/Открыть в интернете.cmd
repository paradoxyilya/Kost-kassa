@echo off
rem Kassa: open the running site to the internet (Cloudflare quick tunnel).
rem First run "Zapustit Kassa.cmd", then this file. Close the window to stop.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0internet.ps1"
