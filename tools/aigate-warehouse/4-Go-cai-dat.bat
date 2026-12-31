@echo off
rem AIGate - go lich chay va xoa khoa da luu
set "S=%LOCALAPPDATA%\AIGateWarehouse\AIGateWarehouse.ps1"
if not exist "%S%" set "S=%~dp0AIGateWarehouse.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -File "%S%" -Mode Remove
echo.
pause
