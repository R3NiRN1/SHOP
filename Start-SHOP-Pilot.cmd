@echo off
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || (echo Install Node.js 24 LTS from https://nodejs.org/ and reopen this file. & pause & exit /b 1)
node pilot/server.mjs
pause
