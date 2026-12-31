# AIGate Warehouse: dừng chương trình đang chạy; khi gỡ cài đặt thì xóa luôn khóa đã lưu và lịch chạy cũ.
# Không xóa dữ liệu đã chép về thư mục Warehouse trên Desktop (anh tự xóa nếu muốn).
param([switch]$Uninstall)
$ErrorActionPreference = 'SilentlyContinue'
Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'powershell.exe' -and ($_.CommandLine -like '*AIGateTray.ps1*' -or $_.CommandLine -like '*AIGateWarehouse.ps1*')) -or ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*AIGate Warehouse*main.mjs*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
if ($Uninstall) {
  try { Unregister-ScheduledTask -TaskName 'AIGate Warehouse' -Confirm:$false } catch {}
  $d = Join-Path $env:LOCALAPPDATA 'AIGateWarehouse'
  foreach ($f in 'aigate.khoa', 'warehouse.khoa', 'aigate.txt', 'phien.txt', 'cau-hinh.json', 'trang-thai.json', 'lan-cuoi.json', 'ten-hang.json', 'dang-chay.lock', 'da-khoa-thu-muc.txt', 'thu-muc.txt') { $p = Join-Path $d $f; if (Test-Path $p) { Remove-Item -LiteralPath $p -Force } }
}
