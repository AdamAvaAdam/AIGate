// Bộ cài sao lưu cho laptop Windows: một tệp PowerShell chạy một lần.
// Nó cất mã tải (mã hóa bằng DPAPI của Windows, chỉ tài khoản Windows đó mở được), tạo việc chạy hằng ngày,
// tải ngay bản sao lưu đầu tiên rồi tự xóa tệp cài (vì tệp cài có mã tải).
// Việc hằng ngày: hỏi máy chủ danh sách bản sao lưu, tải bản nào laptop chưa có, kiểm tra SHA-256, giữ `keep` bản mới nhất.

const ps = (s) => "'" + String(s).replace(/'/g, "''") + "'";

export function laptopScript({ url, token, keep = 14, at = '22:45' }) {
  const runner = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$log = Join-Path $dir 'nhat-ky.txt'
function Ghi($s) { Add-Content -Path $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm') + '  ' + $s) -Encoding UTF8 }
try {
  $cfg = Get-Content (Join-Path $dir 'cau-hinh.json') -Raw | ConvertFrom-Json
  $sec = Get-Content (Join-Path $dir 'ma-tai.dat') | ConvertTo-SecureString
  $tok = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  $h = @{ Authorization = 'Bearer ' + $tok }
  $list = Invoke-RestMethod -Uri ($cfg.url + '/api/backup/list') -Headers $h -TimeoutSec 60
  $moi = 0
  foreach ($f in $list.files) {
    if ($f.name -notmatch '^aigate-\d{4}-\d{2}-\d{2}-\d{4}\.aigbk$') { continue }
    $dst = Join-Path $dir $f.name
    if (Test-Path $dst) { continue }
    $tmp = $dst + '.dang-tai'
    Invoke-WebRequest -Uri ($cfg.url + '/api/backup/file/' + $f.name) -Headers $h -OutFile $tmp -UseBasicParsing -TimeoutSec 3600
    $sha = (Get-FileHash -Algorithm SHA256 -Path $tmp).Hash.ToLower()
    if ($f.sha256 -and $sha -ne $f.sha256) { Remove-Item $tmp -Force; throw ('Tep ' + $f.name + ' tai ve bi hong (SHA-256 khong khop)') }
    Move-Item $tmp $dst -Force
    $moi++
    Ghi ('Da tai ' + $f.name + ' (' + [math]::Round($f.size / 1MB, 1) + ' MB)')
  }
  $all = Get-ChildItem -Path $dir -Filter 'aigate-*.aigbk' | Sort-Object Name -Descending
  $all | Select-Object -Skip ([int]$cfg.keep) | Remove-Item -Force
  if ($moi -eq 0) { Ghi 'Khong co ban moi' }
} catch {
  Ghi ('LOI: ' + $_.Exception.Message)
  exit 1
}
`;

  return '﻿' + String.raw`# Bo cai sao luu AIGate ve laptop (tao tu trang Quan tri, chua ma tai rieng - dung chia se tep nay)
$ErrorActionPreference = 'Stop'
try {
$url = ${ps(url)}
$token = ${ps(token)}
$dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'SaoLuuAIGate'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
@{ url = $url; keep = ${+keep} } | ConvertTo-Json | Set-Content -Path (Join-Path $dir 'cau-hinh.json') -Encoding UTF8
ConvertTo-SecureString $token -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -Path (Join-Path $dir 'ma-tai.dat')
$runner = Join-Path $dir 'tai-sao-luu.ps1'
Set-Content -Path $runner -Encoding UTF8 -Value @'
${runner}'@
$act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $runner + '"')
$trg = New-ScheduledTaskTrigger -Daily -At ${ps(at)}
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3)
Register-ScheduledTask -TaskName 'Sao luu AIGate' -Action $act -Trigger $trg -Settings $set -Description 'Tai ban sao luu AIGate tu may chu ve thu muc SaoLuuAIGate' -Force | Out-Null
Write-Host ('Da cai. Thu muc sao luu: ' + $dir)
Write-Host 'Dang tai ban sao luu dau tien...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runner
Get-Content (Join-Path $dir 'nhat-ky.txt') -Tail 5
Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
Write-Host 'Da xoa tep cai (tep nay co ma tai). Viec tai sao luu se tu chay moi ngay luc ${at}; may tat luc do thi chay khi may mo lai.'
} catch {
  Write-Host ('LOI khi cai: ' + $_.Exception.Message) -ForegroundColor Red
}
Read-Host 'Nhan Enter de dong'
`;
}
