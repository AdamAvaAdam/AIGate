# AIGate Warehouse — biểu tượng cạnh đồng hồ (0.48.0)
# Tự chạy khi anh đăng nhập Windows (bộ cài thêm vào mục Khởi động). Mỗi giờ từ 8h đến 21h gọi AIGateWarehouse.ps1 -Mode Run
# chạy ngầm: đọc Warehouse (chỉ đọc), bỏ số điện thoại, địa chỉ, CCCD trên máy, rồi gửi lên AIGate.
# File này cần lưu dạng UTF-8 có BOM để Windows PowerShell 5.1 đọc đúng chữ Việt.
param([string]$AppDir = $PSScriptRoot)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$ErrorActionPreference = 'Stop'
# lỗi lúc mở thì ghi ra file và báo bằng hộp thoại, không im lặng
trap {
  $msg = $_.Exception.Message + ' (dòng ' + $_.InvocationInfo.ScriptLineNumber + ')'
  try { Add-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'AIGateWarehouse\loi-bieu-tuong.txt') -Value ((Get-Date).ToString('dd/MM HH:mm:ss') + '  ' + $msg) -Encoding UTF8 } catch {}
  [System.Windows.Forms.MessageBox]::Show('AIGate Warehouse gặp lỗi khi mở: ' + $msg + [Environment]::NewLine + [Environment]::NewLine + 'Anh chụp màn hình này gửi An.', 'AIGate Warehouse', 'OK', 'Error') | Out-Null
  exit 1
}
$DataDir = Join-Path $env:LOCALAPPDATA 'AIGateWarehouse'
if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
$Engine = Join-Path $AppDir 'AIGateWarehouse.ps1'
$IconFile = Join-Path $AppDir 'aigate.ico'
$Inv = [Globalization.CultureInfo]::InvariantCulture
$FromHour = 8; $ToHour = 21; $EveryMin = 60

# chỉ một biểu tượng chạy cùng lúc
# (Windows PowerShell 5.1 không cho New-Object nhận [ref], nên dùng ::new)
$created = $false
$mutex = [System.Threading.Mutex]::new($true, 'Local\AIGateWarehouseTray', [ref]$created)
if (-not $created) {
  [System.Windows.Forms.MessageBox]::Show('AIGate Warehouse đang chạy rồi. Biểu tượng chữ A nằm cạnh đồng hồ; nếu không thấy, bấm mũi tên ^ cạnh đồng hồ để hiện các biểu tượng ẩn.', 'AIGate Warehouse') | Out-Null
  exit 0
}

function Has-Wh { return (Test-Path (Join-Path $DataDir 'warehouse.khoa')) }
function Has-Keys { return (Test-Path (Join-Path $DataDir 'aigate.khoa')) -and (Test-Path (Join-Path $DataDir 'warehouse.khoa')) -and (Test-Path (Join-Path $DataDir 'aigate.txt')) }
function Read-Last {
  $f = Join-Path $DataDir 'lan-cuoi.json'
  if (Test-Path $f) { try { return (Get-Content -LiteralPath $f -Raw -Encoding UTF8 | ConvertFrom-Json) } catch {} }
  return $null
}
function Last-Text {
  $l = Read-Last
  if (-not $l) { return 'Chưa gửi lần nào' }
  $t = [datetime]::Parse($l.at, $Inv).ToString('HH:mm dd/MM')
  if ($l.ok) { return "Gửi lúc $t" }
  if ($l.text -eq 'vpn') { return "Lúc $t không vào được Warehouse (chưa bật VPN?)" }
  return "Lúc $t chưa gửi được, xem nhật ký"
}

# ---------- cửa sổ nhập khóa ----------
function Show-Settings {
  $f = New-Object System.Windows.Forms.Form
  $f.Text = 'AIGate Warehouse - cài đặt khóa'
  $f.Size = New-Object System.Drawing.Size(560, 330)
  $f.StartPosition = 'CenterScreen'; $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
  if (Test-Path $IconFile) { $f.Icon = New-Object System.Drawing.Icon($IconFile) }
  $font = New-Object System.Drawing.Font('Segoe UI', 9.5)
  $f.Font = $font
  $y = 14
  $intro = New-Object System.Windows.Forms.Label
  $intro.Text = "Chương trình chỉ đọc Warehouse, mỗi giờ từ 8h đến 21h gửi đơn, khách và công nợ lên AIGate. Số điện thoại, địa chỉ, CCCD bị bỏ trên máy này. Hai khóa được Windows mã hóa, chỉ tài khoản Windows của anh đọc được."
  $intro.SetBounds(16, $y, 520, 54); $f.Controls.Add($intro); $y += 62
  $mk = {
    param($label, $text, $pw)
    $l = New-Object System.Windows.Forms.Label; $l.Text = $label; $l.SetBounds(16, $script:y + 3, 150, 22); $f.Controls.Add($l)
    $t = New-Object System.Windows.Forms.TextBox; $t.SetBounds(170, $script:y, 360, 24); $t.Text = $text; if ($pw) { $t.UseSystemPasswordChar = $true }; $f.Controls.Add($t)
    $script:y += 34
    return $t
  }
  $script:y = $y
  $urlNow = 'https://ai.workshub.cloud'; $uf = Join-Path $DataDir 'aigate.txt'; if (Test-Path $uf) { $urlNow = (Get-Content -LiteralPath $uf -Raw).Trim() }
  $tUrl = & $mk 'Địa chỉ AIGate' $urlNow $false
  $tPush = & $mk 'Khóa gửi AIGate' '' $true
  $tWh = & $mk 'Khóa API Warehouse' '' $true
  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = $(if (Has-Keys) { 'Đã có khóa. Để trống ô nào thì giữ khóa cũ ô đó.' } else { 'Khóa gửi tạo ở AIGate: Quản trị > Giao việc. Chưa có thì để trống, vẫn chạy thử được.' })
  $hint.ForeColor = [System.Drawing.Color]::DimGray; $hint.SetBounds(16, $script:y, 520, 22); $f.Controls.Add($hint)
  $ok = New-Object System.Windows.Forms.Button; $ok.Text = 'Lưu và bắt đầu'; $ok.SetBounds(300, 250, 130, 30)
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
  $r = $f.ShowDialog()
  $f.Dispose()
  return ($r -eq 'OK')
}

# ---------- chạy lấy số (tiến trình riêng, chạy ngầm) ----------
$script:proc = $null
$script:lastStart = [datetime]::MinValue
function Start-Sync([string]$mode, [bool]$visible) {
  if ($script:proc -and -not $script:proc.HasExited) { $tray.ShowBalloonTip(4000, 'AIGate Warehouse', 'Đang lấy số, chờ lượt này xong.', 'Info'); return }
  $pargs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $Engine + '"'), '-Mode', $mode)
  if (-not $visible) { $pargs += '-Quiet' }
  $style = $(if ($visible) { 'Normal' } else { 'Hidden' })
  if ($visible) { $pargs = @('-NoExit') + $pargs }
  $script:proc = Start-Process -FilePath 'powershell.exe' -ArgumentList $pargs -WindowStyle $style -PassThru
  $script:lastStart = Get-Date
  $script:watch = ($mode -eq 'Run')
  $tray.Text = 'AIGate Warehouse: đang lấy số...'
}
function Due {
  $now = Get-Date
  if ($now.Hour -lt $FromHour -or $now.Hour -gt $ToHour) { return $false }
  if (-not (Has-Keys)) { return $false }
  $l = Read-Last
  $last = $script:lastStart
  if ($l -and $l.at) { $t = [datetime]::Parse($l.at, $Inv); if ($t -gt $last) { $last = $t } }
  return (($now - $last).TotalMinutes -ge $EveryMin)
}

# ---------- biểu tượng ----------
$tray = New-Object System.Windows.Forms.NotifyIcon
if (Test-Path $IconFile) { $tray.Icon = New-Object System.Drawing.Icon($IconFile) } else { $tray.Icon = [System.Drawing.SystemIcons]::Application }
$tray.Text = 'AIGate Warehouse'
$tray.Visible = $true
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miState = $menu.Items.Add('...'); $miState.Enabled = $false
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miRun = $menu.Items.Add('Lấy số ngay')
$miDry = $menu.Items.Add('Chạy thử (không gửi lên AIGate)')
$miKeys = $menu.Items.Add('Cài đặt khóa...')
$miLog = $menu.Items.Add('Mở nhật ký')
$miWeb = $menu.Items.Add('Mở AIGate')
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miQuit = $menu.Items.Add('Thoát (ngừng tự lấy số)')
$tray.ContextMenuStrip = $menu
$menu.Add_Opening({ $miState.Text = Last-Text })
function After-Save { if (Has-Keys) { Start-Sync 'Run' $false } else { $tray.ShowBalloonTip(8000, 'AIGate Warehouse', 'Đã lưu khóa Warehouse. Bấm chuột phải, chọn Chạy thử. Khi AIGate có khóa gửi, dán thêm ở Cài đặt khóa.', 'Info') } }
$miRun.Add_Click({ if (Has-Keys) { Start-Sync 'Run' $false; $tray.ShowBalloonTip(3000, 'AIGate Warehouse', 'Đang lấy số Warehouse...', 'Info') } elseif (Show-Settings) { After-Save } })
$miDry.Add_Click({ if ((Has-Wh) -or (Show-Settings)) { Start-Sync 'Dry' $true } })
$miKeys.Add_Click({ if (Show-Settings) { After-Save } })
$miLog.Add_Click({ $lf = Join-Path $DataDir 'nhat-ky.txt'; if (Test-Path $lf) { Start-Process notepad.exe $lf } })
$miWeb.Add_Click({ $uf = Join-Path $DataDir 'aigate.txt'; $u = 'https://ai.workshub.cloud'; if (Test-Path $uf) { $u = (Get-Content -LiteralPath $uf -Raw).Trim() }; if ($u -match '^https://') { Start-Process $u } })
$miQuit.Add_Click({
  $a = [System.Windows.Forms.MessageBox]::Show('Thoát thì máy không tự lấy số nữa cho đến lần mở máy sau (hoặc mở lại AIGate Warehouse ở menu Start). Thoát?', 'AIGate Warehouse', 'YesNo', 'Question')
  if ($a -eq 'Yes') { $tray.Visible = $false; [System.Windows.Forms.Application]::Exit() }
})
$tray.Add_DoubleClick({ $tray.ShowBalloonTip(5000, 'AIGate Warehouse', (Last-Text), 'Info') })

# mỗi phút xem đến giờ lấy số chưa; lượt xong thì báo khi lỗi
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 60000
$timer.Add_Tick({
  try {
    if ($script:proc -and $script:proc.HasExited -and $script:watch) {
      $script:watch = $false
      $l = Read-Last
      $tray.Text = ('AIGate Warehouse: ' + (Last-Text)).Substring(0, [math]::Min(63, ('AIGate Warehouse: ' + (Last-Text)).Length))
      if ($l -and -not $l.ok -and $l.text -ne 'vpn') { $tray.ShowBalloonTip(8000, 'AIGate Warehouse', 'Chưa gửi được số lên AIGate. Bấm chuột phải vào biểu tượng, chọn Mở nhật ký.', 'Warning') }
    }
    if (Due) { Start-Sync 'Run' $false }
  } catch {}
})
$timer.Start()

# lần đầu: chưa có khóa thì mở cửa sổ nhập khóa; có rồi thì lấy số ngay nếu đang trong giờ
if (-not (Has-Wh)) {
  $tray.ShowBalloonTip(6000, 'AIGate Warehouse', 'Dán khóa Warehouse (và khóa gửi AIGate nếu đã có) để bắt đầu.', 'Info')
  if (Show-Settings) { After-Save }
} else {
  $tray.ShowBalloonTip(5000, 'AIGate Warehouse', 'Đang chạy. Bấm chuột phải vào chữ A cạnh đồng hồ để Chạy thử hoặc Lấy số ngay.', 'Info')
  if (Due) { Start-Sync 'Run' $false }
}

[System.Windows.Forms.Application]::Run()
$timer.Stop(); $tray.Dispose(); $mutex.ReleaseMutex()
