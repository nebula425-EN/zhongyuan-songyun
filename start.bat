@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting Zhongyuan Songyun Studio ...
echo.

set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

start "" http://localhost:8787
"%NODE_EXE%" server.js
echo.
echo Server stopped.
pause
