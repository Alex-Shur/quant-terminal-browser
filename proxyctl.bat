@echo off
setlocal
cd /d "%~dp0proxy" || exit /b 1
uv run --locked manage.py %*
exit /b %errorlevel%
