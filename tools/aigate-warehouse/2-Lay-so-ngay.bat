@echo off
rem AIGate - lay so Warehouse (chi doc Warehouse)
set "S=%LOCALAPPDATA%\AIGateWarehouse\AIGateWarehouse.ps1"
if not exist "%S%" set "S=%~dp0AIGateWarehouse.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%S%" -Mode Run
echo.
pause
