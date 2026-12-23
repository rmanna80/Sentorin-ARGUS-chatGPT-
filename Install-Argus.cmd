@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\python.exe" (
  echo Use the offline Windows ZIP for installation, or run Start-Argus.cmd from source.
  pause
  exit /b 1
)
runtime\python.exe -B install.py
if errorlevel 1 (
  echo Installation did not finish. See README.md.
  pause
  exit /b 1
)
echo ARGUS is ready in your Start menu.
pause
