@echo off
cd /d "%~dp0"
if exist "Toy-Soldier-CTF.html" (
    start "" "%~dp0Toy-Soldier-CTF.html"
    exit /b
)
python play.py
if errorlevel 1 pause
