@echo off
REM ============================================================
REM  KHAN AI - build a standalone Windows executable
REM  Run this AFTER install.bat
REM ============================================================
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo  Virtual environment missing. Run install.bat first.
    pause
    exit /b 1
)

echo  Installing PyInstaller...
call .venv\Scripts\activate.bat
python -m pip install --upgrade pyinstaller

echo  Building khanai-core.exe...
pyinstaller --noconfirm --clean --onefile ^
    --name khanai-core ^
    --hidden-import khanai.server ^
    --hidden-import khanai.tools.registry ^
    --hidden-import khanai.llm.offline ^
    khanai\__main__.py

echo.
echo  Done. The executable is at: dist\khanai-core.exe
echo  Run it with:  dist\khanai-core.exe
echo  It serves the API on http://127.0.0.1:8000
pause
