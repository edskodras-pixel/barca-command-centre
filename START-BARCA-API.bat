@echo off
cd /d "%~dp0"
py -3 barca_api.py
if errorlevel 1 (
  echo.
  echo Python could not start. Install Python 3 from https://www.python.org/downloads/
  pause
)
