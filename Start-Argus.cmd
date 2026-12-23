@echo off
setlocal
cd /d "%~dp0"
if exist "runtime\python.exe" (
  "runtime\python.exe" -B app.py
  if errorlevel 1 goto fail
  exit /b 0
)
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv || goto fail
)
if not exist ".venv\ready-02" (
  echo Installing dependencies. Internet required for first source setup.
  ".venv\Scripts\python.exe" -m pip install --only-binary=:all: -r requirements.lock || goto fail
  echo ok > ".venv\ready-02"
)
".venv\Scripts\python.exe" app.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo Close any running ARGUS instance. Check README.md for installation and repair steps.
pause
exit /b 1
