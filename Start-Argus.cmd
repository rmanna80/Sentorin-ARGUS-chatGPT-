@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv || py -3.11 -m venv .venv || goto fail
)
if not exist ".venv\ready" (
  echo Installing dependencies in this folder. Internet required for first setup.
  .venv\Scripts\python -m pip install -r requirements.txt || goto fail
  echo ok > .venv\ready
)
.venv\Scripts\python app.py
if errorlevel 1 goto fail
exit /b
:fail
echo Check for 64-bit Python 3.12 or 3.11 with the Windows py launcher, then retry.
pause
