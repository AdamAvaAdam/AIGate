# AIGate Warehouse: dung bieu tuong dang chay; khi go cai dat thi xoa luon khoa da luu va lich chay cu
param([switch]$Uninstall)
$ErrorActionPreference = 'SilentlyContinue'
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*AIGateTray.ps1*' -or $_.CommandLine -like '*AIGateWarehouse.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
if ($Uninstall) {
  try { Unregister-ScheduledTask -TaskName 'AIGate Warehouse' -Confirm:$false } catch {}
  $d = Join-Path $env:LOCALAPPDATA 'AIGateWarehouse'
  foreach ($f in 'aigate.khoa', 'warehouse.khoa', 'aigate.txt', 'trang-thai.json', 'lan-cuoi.json', 'ten-hang.json', 'dang-chay.lock') { $p = Join-Path $d $f; if (Test-Path $p) { Remove-Item -LiteralPath $p -Force } }
}
