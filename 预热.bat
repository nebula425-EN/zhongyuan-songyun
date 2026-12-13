@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   Prewarm: product + scene images
echo   (one-time, 3-5 min)
echo   Make sure start.bat is running first.
echo ============================================
echo.

set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

echo [1/2] Prewarming product images...
"%NODE_EXE%" prewarm.js
echo.

echo [2/2] Prewarming scene images (8)...
"%NODE_EXE%" scene-prewarm.js
echo.

echo All prewarm finished.
pause
