@echo off
setlocal
cd /d "%~dp0proxy" || exit /b 1
uv run --locked proxy.py --moex-proxy --port 4175 %*
if errorlevel 1 (
  pause
  exit /b 1
)
