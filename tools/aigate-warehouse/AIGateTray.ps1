# AIGate Warehouse — biểu tượng chữ A cạnh đồng hồ (bản 2.2)
# Tự chạy khi anh đăng nhập Windows. Mở chương trình nền (node\node.exe app\main.mjs serve): chép Warehouse về máy (chỉ đọc Warehouse),
# lịch mỗi giờ 8h–21h, bảng điều khiển trên trình duyệt chỉ mở được trên máy này.
# Biểu tượng này giữ việc nhập khóa (Windows mã hóa DPAPI, chỉ tài khoản Windows của anh đọc được) và các lối tắt.
# File này cần lưu dạng UTF-8 có BOM để Windows PowerShell 5.1 đọc đúng chữ Việt.
param([string]$AppDir = $PSScriptRoot, [switch]$Open)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$ErrorActionPreference = 'Stop'
trap {
  $msg = $_.Exception.Message + ' (dòng ' + $_.InvocationInfo.ScriptLineNumber + ')'
  try { Add-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'AIGateWarehouse\loi-bieu-tuong.txt') -Value ((Get-Date).ToString('dd/MM HH:mm:ss') + '  ' + $msg) -Encoding UTF8 } catch {}
  [System.Windows.Forms.MessageBox]::Show('AIGate Warehouse gặp lỗi khi mở: ' + $msg + [Environment]::NewLine + [Environment]::NewLine + 'Anh chụp màn hình này gửi An.', 'AIGate Warehouse', 'OK', 'Error') | Out-Null
  exit 1
}
$DataDir = Join-Path $env:LOCALAPPDATA 'AIGateWarehouse'
if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
$IconFile = Join-Path $AppDir 'aigate.ico'
$Node = Join-Path $AppDir 'node\node.exe'
$Main = Join-Path $AppDir 'app\main.mjs'
$Port = 47811
$Base = "http://127.0.0.1:$Port"

# chỉ một biểu tượng (Windows PowerShell 5.1 không cho New-Object nhận [ref], nên dùng ::new)
$created = $false
$mutex = [System.Threading.Mutex]::new($true, 'Local\AIGateWarehouseTray', [ref]$created)
if (-not $created) {
  # đã chạy rồi: mở luôn bảng điều khiển
  $tf = Join-Path $DataDir 'phien.txt'
  if (Test-Path $tf) { Start-Process ("$Base/#" + (Get-Content -LiteralPath $tf -Raw).Trim()) }
  exit 0
}

function Has-Wh { return (Test-Path (Join-Path $DataDir 'warehouse.khoa')) }
function Token { $tf = Join-Path $DataDir 'phien.txt'; if (Test-Path $tf) { return (Get-Content -LiteralPath $tf -Raw).Trim() }; return '' }

# ---------- cửa sổ nhập khóa ----------
function Show-Settings {
  $f = New-Object System.Windows.Forms.Form
  $f.Text = 'AIGate Warehouse - cài đặt khóa'
  $f.Size = New-Object System.Drawing.Size(560, 330)
  $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false; $f.TopMost = $true
  if (Test-Path $IconFile) { $f.Icon = New-Object System.Drawing.Icon($IconFile) }
  $f.Font = New-Object System.Drawing.Font('Segoe UI', 9.5)
  $intro = New-Object System.Windows.Forms.Label
  $intro.Text = "Chương trình chỉ đọc Warehouse và chép về thư mục dữ liệu trên máy anh (xem trên bảng điều khiển). Chỉ loại dữ liệu anh tick trên bảng điều khiển mới được đẩy lên AIGate. Hai khóa được Windows mã hóa, chỉ tài khoản Windows của anh đọc được."
  $intro.SetBounds(16, 14, 520, 54); $f.Controls.Add($intro)
  $script:y = 76
  $mk = {
    param($label, $text, $pw)
    $l = New-Object System.Windows.Forms.Label; $l.Text = $label; $l.SetBounds(16, $script:y + 3, 150, 22); $f.Controls.Add($l)
    $t = New-Object System.Windows.Forms.TextBox; $t.SetBounds(170, $script:y, 360, 24); $t.Text = $text; if ($pw) { $t.UseSystemPasswordChar = $true }; $f.Controls.Add($t)
    $script:y += 34
    return $t
  }
  $urlNow = 'https://ai.workshub.cloud'; $uf = Join-Path $DataDir 'aigate.txt'; if (Test-Path $uf) { $urlNow = (Get-Content -LiteralPath $uf -Raw).Trim() }
  $tUrl = & $mk 'Địa chỉ AIGate' $urlNow $false
  $tPush = & $mk 'Khóa gửi AIGate' '' $true
  $tWh = & $mk 'Khóa API Warehouse' '' $true
  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = $(if (Has-Wh) { 'Đã có khóa. Để trống ô nào thì giữ khóa cũ ô đó.' } else { 'Khóa gửi tạo ở AIGate: Quản trị > Giao việc. Chưa có thì để trống, vẫn chép số về máy được.' })
  $hint.ForeColor = [System.Drawing.Color]::DimGray; $hint.SetBounds(16, $script:y, 520, 22); $f.Controls.Add($hint)
  $ok = New-Object System.Windows.Forms.Button; $ok.Text = 'Lưu'; $ok.SetBounds(330, 250, 100, 30)
  $cancel = New-Object System.Windows.Forms.Button; $cancel.Text = 'Thôi'; $cancel.SetBounds(440, 250, 90, 30); $cancel.DialogResult = 'Cancel'
  $f.Controls.Add($ok); $f.Controls.Add($cancel); $f.AcceptButton = $ok; $f.CancelButton = $cancel
  $ok.Add_Click({
    $u = $tUrl.Text.Trim().TrimEnd('/')
    if ($u -notmatch '^https://[^\s/]+') { [System.Windows.Forms.MessageBox]::Show('Địa chỉ AIGate phải bắt đầu bằng https://', 'AIGate Warehouse') | Out-Null; return }
    if (-not (Has-Wh) -and -not $tWh.Text) { [System.Windows.Forms.MessageBox]::Show('Dán khóa API Warehouse.', 'AIGate Warehouse') | Out-Null; return }
    Set-Content -LiteralPath (Join-Path $DataDir 'aigate.txt') -Value $u -Encoding ASCII
    if ($tPush.Text) { ConvertTo-SecureString $tPush.Text.Trim() -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath (Join-Path $DataDir 'aigate.khoa') -Encoding ASCII }
    if ($tWh.Text) { ConvertTo-SecureString $tWh.Text.Trim() -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath (Join-Path $DataDir 'warehouse.khoa') -Encoding ASCII }
    $tPush.Text = ''; $tWh.Text = ''
    $f.DialogResult = 'OK'; $f.Close()
  })
  $r = $f.ShowDialog(); $f.Dispose()
  return ($r -eq 'OK')
}

# ---------- chương trình nền ----------
$script:proc = $null
$script:quitting = $false
$script:fails = 0
function Start-App {
  if ($script:proc -and -not $script:proc.HasExited) { return }
  # ghi lỗi của chương trình nền ra file để biết vì sao nó dừng (biểu tượng này chạy ẩn nên chương trình nền cũng ẩn)
  $script:proc = Start-Process -FilePath $Node -ArgumentList @('--no-warnings', ('"' + $Main + '"'), 'serve') -NoNewWindow -PassThru -RedirectStandardOutput (Join-Path $DataDir 'chuong-trinh-nen.txt') -RedirectStandardError (Join-Path $DataDir 'chuong-trinh-nen-loi.txt')
  $script:startedAt = Get-Date
}
function Call-App([string]$p, $body) {
  $h = @{ 'x-phien' = (Token) }
  if ($null -eq $body) { return Invoke-RestMethod -Uri ($Base + $p) -Headers $h -TimeoutSec 10 }
  return Invoke-RestMethod -Uri ($Base + $p) -Method Post -Headers $h -ContentType 'application/json' -Body (ConvertTo-Json -InputObject $body -Compress) -TimeoutSec 30
}
function Open-Dash { $t = Token; if ($t) { Start-Process ("$Base/#" + $t) } else { $tray.ShowBalloonTip(4000, 'AIGate Warehouse', 'Chương trình đang khởi động, thử lại sau vài giây.', 'Info') } }

# ---------- biểu tượng ----------
$tray = New-Object System.Windows.Forms.NotifyIcon
if (Test-Path $IconFile) { $tray.Icon = New-Object System.Drawing.Icon($IconFile) } else { $tray.Icon = [System.Drawing.SystemIcons]::Application }
$tray.Text = 'AIGate Warehouse'
$tray.Visible = $true
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miDash = $menu.Items.Add('Mở bảng điều khiển'); $miDash.Font = New-Object System.Drawing.Font($miDash.Font, [System.Drawing.FontStyle]::Bold)
$miRun = $menu.Items.Add('Lấy số ngay')
$miKeys = $menu.Items.Add('Cài đặt khóa...')
$miLog = $menu.Items.Add('Mở nhật ký')
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miQuit = $menu.Items.Add('Thoát (ngừng tự lấy số)')
$tray.ContextMenuStrip = $menu
$miDash.Add_Click({ Open-Dash })
$tray.Add_DoubleClick({ Open-Dash })
$miRun.Add_Click({ try { Call-App '/api/sync' @{} | Out-Null; $tray.ShowBalloonTip(3000, 'AIGate Warehouse', 'Đang lấy số Warehouse. Mở bảng điều khiển để xem.', 'Info') } catch { $tray.ShowBalloonTip(5000, 'AIGate Warehouse', ('Chưa gọi được chương trình nền: ' + $_.Exception.Message), 'Warning') } })
$miKeys.Add_Click({ if (Show-Settings) { $tray.ShowBalloonTip(4000, 'AIGate Warehouse', 'Đã lưu khóa.', 'Info') } })
$miLog.Add_Click({ $lf = Join-Path $DataDir 'nhat-ky.txt'; if (Test-Path $lf) { Start-Process notepad.exe $lf } })
$miQuit.Add_Click({
  $a = [System.Windows.Forms.MessageBox]::Show('Thoát thì máy không tự lấy số nữa cho đến lần mở máy sau (hoặc mở lại AIGate Warehouse ở menu Start). Thoát?', 'AIGate Warehouse', 'YesNo', 'Question')
  if ($a -eq 'Yes') {
    $script:quitting = $true
    try { Call-App '/api/quit' @{} | Out-Null } catch {}
    Start-Sleep -Milliseconds 400
    if ($script:proc -and -not $script:proc.HasExited) { try { $script:proc.Kill() } catch {} }
    $tray.Visible = $false; [System.Windows.Forms.Application]::Exit()
  }
})

# chương trình nền tắt bất ngờ thì mở lại
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 30000
$timer.Add_Tick({
  try {
    if (-not $script:quitting -and $script:proc -and $script:proc.HasExited) {
      $script:fails++
      $ef = Join-Path $DataDir 'chuong-trinh-nen-loi.txt'; $err = ''
      if (Test-Path $ef) { $err = ((Get-Content -LiteralPath $ef -Encoding UTF8 | Where-Object { $_ -match '\S' } | Select-Object -Last 2) -join ' ') }
      if ($script:fails -le 3) { Start-App }
      if ($script:fails -eq 3) { $tray.ShowBalloonTip(10000, 'AIGate Warehouse', ('Chương trình nền dừng liên tục: ' + $err).Substring(0, [math]::Min(250, ('Chương trình nền dừng liên tục: ' + $err).Length)), 'Error') }
    } elseif ($script:proc -and -not $script:proc.HasExited -and ((Get-Date) - $script:startedAt).TotalMinutes -gt 5) { $script:fails = 0 }
  } catch {}
})
$timer.Start()

if (-not (Test-Path $Node) -or -not (Test-Path $Main)) { throw "Thiếu tệp chương trình trong $AppDir, anh cài lại bộ cài." }
if (-not (Has-Wh)) {
  $tray.ShowBalloonTip(6000, 'AIGate Warehouse', 'Dán khóa Warehouse (và khóa gửi AIGate nếu đã có) để bắt đầu.', 'Info')
  [void](Show-Settings)
}
Start-App
# chờ chương trình nền sẵn sàng (cổng 47811 nhận kết nối) rồi mới báo; mở từ menu Start hoặc sau khi cài thì tự mở bảng điều khiển
$script:waitTicks = 0
$wait = New-Object System.Windows.Forms.Timer
$wait.Interval = 1000
$wait.Add_Tick({ try {
  $script:waitTicks++
  $up = $false
  try { $c = [System.Net.Sockets.TcpClient]::new(); $ar = $c.BeginConnect('127.0.0.1', $Port, $null, $null); $up = $ar.AsyncWaitHandle.WaitOne(300) -and $c.Connected; $c.Close() } catch {}
  if ($up -and (Token)) {
    $wait.Stop()
    if ($Open) { Open-Dash } else { $tray.ShowBalloonTip(5000, 'AIGate Warehouse', 'Đang chạy. Bấm đúp chữ A cạnh đồng hồ để mở bảng điều khiển.', 'Info') }
  } elseif ($script:waitTicks -ge 90 -or ($script:proc -and $script:proc.HasExited)) {
    $wait.Stop()
    $ef = Join-Path $DataDir 'chuong-trinh-nen-loi.txt'; $err = ''
    if (Test-Path $ef) { $err = ((Get-Content -LiteralPath $ef -Encoding UTF8 | Where-Object { $_ -match '\S' } | Select-Object -Last 3) -join ' ') }
    $msg = 'Chương trình nền chưa chạy được. ' + $(if ($err) { $err } else { 'Chưa có thông báo lỗi.' })
    Add-Content -LiteralPath (Join-Path $DataDir 'loi-bieu-tuong.txt') -Value ((Get-Date).ToString('dd/MM HH:mm:ss') + '  ' + $msg) -Encoding UTF8
    [System.Windows.Forms.MessageBox]::Show($msg + [Environment]::NewLine + [Environment]::NewLine + 'Anh chụp màn hình này gửi An. Biểu tượng sẽ tự thử chạy lại trong 30 giây.', 'AIGate Warehouse', 'OK', 'Warning') | Out-Null
  }
} catch { try { $wait.Stop() } catch {} } })
$wait.Start()
[System.Windows.Forms.Application]::Run()
$timer.Stop(); $tray.Dispose(); $mutex.ReleaseMutex()
