@echo off
rem AIGate - doc thu Warehouse, KHONG gui len AIGate, ghi bao cao ra Desktop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0AIGateWarehouse.ps1" -Mode Dry
echo.
pause
