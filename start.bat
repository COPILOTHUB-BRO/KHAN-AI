@echo off
REM ============================================================
REM  KHAN AI - launch the desktop assistant
REM ============================================================
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo  Virtual environment missing. Please run install.bat first.
    pause
    exit /b 1
)

echo  Starting KHAN AI backend on port 8000...
start "KHAN AI Core" cmd /k ".venv\Scripts\python.exe -m uvicorn khanai.server:app --host 127.0.0.1 --port 8000"

echo  Starting KHAN AI interface on port 4000...
call .venv\Scripts\activate.bat
where bun >nul 2>&1
if %errorlevel%==0 (
    bun install
    bun run dev --port 4000
) else (
    where npm >nul 2>&1
    if %errorlevel%==0 (
        npm install
        npm run dev -- --port 4000
    ) else (
        echo  Please install Bun or Node.js to run the interface.
        pause
    )
)
