@echo off
setlocal
title Travel Memory - Local Preview
cd /d "%~dp0" || goto missing
if not exist "scripts\local-preview.mjs" goto missing
if not exist "work" mkdir "work"
if not exist "work" goto missing
set "LOG=work\preview-start.log"
echo [%DATE% %TIME%] Starting local preview > "%LOG%"
echo Travel Memory - Starting locally. Keep this window open.
if not exist "node_modules\vinext" goto missing
where node.exe >> "%LOG%" 2>&1 || goto failed
node.exe --version >> "%LOG%" 2>&1 || goto failed
echo Waiting for the local server...
echo Open http://127.0.0.1:5181/demo/tokyo when ready.
echo Keep this window open. Ctrl+C stops the server.
node.exe scripts\local-preview.mjs --open-browser >> "%LOG%" 2>&1
:failed
echo Preview stopped. Log: "%CD%\%LOG%"
powershell.exe -NoProfile -Command "Get-Content -LiteralPath 'work\preview-start.log' -Tail 15"
pause
exit /b 1
:missing
echo Open Preview.cmd in the full travel-memory project folder.
echo Current folder: "%CD%"
echo Check that scripts and node_modules are present.
pause
exit /b 1
