@echo off
chcp 65001 >nul
title sayed212 - Score Reels
cd /d "%~dp0"

echo.
echo   Starting sayed212 (score reels)...
echo.

rem --- Node.js and FFmpeg must be installed (see README) ---
where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js is not installed. Get it from https://nodejs.org then run this again.
  echo.
  pause
  exit /b 1
)
where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo   FFmpeg is not installed. Run:  winget install Gyan.FFmpeg
  echo   then close this window and run start.bat again.
  echo.
  pause
  exit /b 1
)

rem --- First run: install the packages (WhatsApp sending uses your installed Google Chrome,
rem     so Puppeteer's own browser download is skipped). ---
node -e "import('whatsapp-web.js').then(()=>process.exit(0),()=>process.exit(1))" >nul 2>nul
if errorlevel 1 (
  echo   First start: installing packages, this takes a minute...
  set PUPPETEER_SKIP_DOWNLOAD=true
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo   Installing failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
  echo.
)

echo   Keep this window open while you use it. Close it to stop.
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul & start "" http://localhost:3005"

node server.js

echo.
echo   sayed212 stopped.
pause
