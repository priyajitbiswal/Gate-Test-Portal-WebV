@echo off
title GATE Practice Portal
cd /d "%~dp0"

rem ---- first run: set up a private Python environment in the .venv folder ----
if exist ".venv\Scripts\python.exe" goto run

set "PY="
py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY python --version >nul 2>&1 && set "PY=python"
if not defined PY (
  echo.
  echo  Python is not installed.
  echo  1. Download it from  https://www.python.org/downloads/
  echo  2. While installing, tick "Add python.exe to PATH".
  echo  3. Then double-click this file again.
  echo.
  pause
  exit /b 1
)

%PY% -c "import sys; sys.exit(sys.version_info < (3, 9))" || (
  echo.
  echo  Your Python is too old. Please install Python 3.9 or newer from https://www.python.org/downloads/
  echo.
  pause
  exit /b 1
)

echo.
echo  First start: setting things up. This takes about a minute and needs internet once...
%PY% -m venv .venv || goto setupfail
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r requirements.txt || goto setupfail

:run
".venv\Scripts\python.exe" run.py
echo.
echo  The portal has stopped.
pause
exit /b 0

:setupfail
echo.
echo  Setup failed. Check your internet connection and try again.
if exist ".venv" rmdir /s /q ".venv"
pause
exit /b 1
