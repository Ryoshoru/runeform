@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto :missing
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :missing
if not exist "node_modules\.bin\electron.cmd" goto :install
if not exist "node_modules\pngjs\package.json" goto :install
if not exist "node_modules\manifold-3d\manifold.wasm" goto :install
if exist "node_modules\three-mesh-bvh\package.json" goto :run
:install
  call npm ci
  if errorlevel 1 goto :failed
:run
call npm start
if errorlevel 1 goto :failed
exit /b 0
:missing
echo Install Node.js 24 LTS or later from https://nodejs.org/ and run Runeform again.
:failed
pause
exit /b 1
