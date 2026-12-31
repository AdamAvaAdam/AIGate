@echo off
rem AIGate - cai dat lay so Warehouse tu dong moi gio 8h-21h (chi doc Warehouse)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0AIGateWarehouse.ps1" -Mode Setup
echo.
pause
