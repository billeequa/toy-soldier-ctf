@echo off
cd /d "%~dp0"
py -3 -c "import sys" >nul 2>&1
if not errorlevel 1 (
    py -3 play.py
    if errorlevel 1 pause
    exit /b
)
python -c "import sys; assert sys.version_info.major == 3" >nul 2>&1
if not errorlevel 1 (
    python play.py
    if errorlevel 1 pause
    exit /b
)
if exist "Toy-Soldier-CTF.html" (
    start "" "%~dp0Toy-Soldier-CTF.html"
    exit /b
)
echo Install Python 3 to run the source checkout.
pause
