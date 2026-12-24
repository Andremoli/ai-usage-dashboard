@echo off
title AI Usage Dashboard
set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%NODE%" goto run
set "NODE=node"
where node >nul 2>nul && goto run
echo Node.js is required to read your AI usage.
echo Install the LTS version from https://nodejs.org and open this file again.
pause
exit /b 1
:run
if not exist "%~dp0app\update.mjs" (
  echo Extract the whole ZIP to a folder first, then open this file again.
  pause
  exit /b 1
)
echo Updating AI usage, this takes a few seconds...
"%NODE%" "%~dp0app\update.mjs" --register
start "" "%~dp0app\dashboard.html"
