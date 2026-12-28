@echo off
REM ============================================================
REM  KHAN AI - one time installation (Windows 10 / 11)
REM ============================================================
setlocal

echo.
echo  [1/5] Checking Python...
python --version >nul 2>&1
if errorlevel 1 (
    echo  ERROR: Python 3.11+ was not found.
    echo  Install it from https://www.python.org/downloads/ and tick "Add Python to PATH".
    pause
    exit /b 1
)

echo  [2/5] Creating virtual environment...
if not exist ".venv" (
    python -m venv .venv
)

echo  [3/5] Installing Python packages...
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

echo  [4/5] Installing browser engine for the research agent...
python -m playwright install chromium
if errorlevel 1 echo  WARNING: Playwright browser install failed. Web research will be limited.

echo  [5/5] Preparing configuration...
if not exist ".env" (
    copy ".env.example" ".env" >nul
    echo  Created .env from .env.example - add your API key there or in the Settings screen.
)

echo.
echo  Installation complete. Run "start.bat" to launch KHAN AI.
pause
