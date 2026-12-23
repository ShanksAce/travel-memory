@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node.exe "%~dp0scripts\configure-resend.mjs"
set result=%errorlevel%
pause
exit /b %result%
