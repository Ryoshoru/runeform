@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto :missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :missing
if not exist "node_modules\.bin\electron.cmd" (
  call npm ci
  if errorlevel 1 goto :failed
)
call npm start
if errorlevel 1 goto :failed
exit /b 0
:missing
echo Install Node.js 24 LTS or later from https://nodejs.org/ and run Runeform again.
:failed
pause
exit /b 1
