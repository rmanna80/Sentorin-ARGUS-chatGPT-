@echo off
setlocal
cd /d "%~dp0"
echo Run from the extracted ZIP folder after closing ARGUS.
echo Encrypted browser history, exported reports and optional models are retained.
choice /m "Remove the installed ARGUS application"
if errorlevel 2 exit /b 0
runtime\python.exe -B install.py --remove
pause
