@echo off
title Classroom Bank
cd /d "%~dp0"

if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" server.py
) else (
    python server.py
)

echo.
echo The Classroom Bank has stopped. Press any key to exit.
pause >nul
