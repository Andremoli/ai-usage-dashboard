@echo off
title Dashboard consumi
set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%NODE%" goto avvia
set "NODE=node"
where node >nul 2>nul && goto avvia
echo Manca Node.js, necessario per leggere i consumi.
echo Installalo da https://nodejs.org (versione LTS) e riapri questo file.
pause
exit /b 1
:avvia
if not exist "%~dp0file\aggiorna.mjs" (
  echo Estrai prima tutto lo zip in una cartella, poi riapri questo file.
  pause
  exit /b 1
)
echo Aggiorno i consumi, qualche secondo...
"%NODE%" "%~dp0file\aggiorna.mjs"
start "" "%~dp0file\pagina.html"
