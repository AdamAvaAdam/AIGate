# AIGate - lay so Warehouse tu dong (0.48.0)
# Chay tren may anh Dung (Windows PowerShell 5.1), CHI DOC Warehouse, khong sua gi tren Warehouse.
# Moi gio tu 8h den 21h: doc don hang + dong hang (7 ngay gan nhat va don vua sua), khach, ten hang, cong no;
# bo so dien thoai, dia chi, ghi chu, ma so thue, CCCD ngay tren may; roi gui len AIGate bang khoa gui rieng.
# Khoa Warehouse va khoa gui AIGate luu ma hoa bang Windows (DPAPI): chi tai khoan Windows cua anh tren may nay doc duoc.
#
# Cach chay:  -Mode Setup  (cai dat lan dau: hoi khoa, tao lich chay moi gio, lay so 6 thang)
#             -Mode Run    (lay va gui ngay)
#             -Mode Dry    (doc thu, KHONG gui len AIGate, ghi bao cao ra Desktop)
#             -Mode Remove (go lich chay va xoa khoa da luu)
param([string]$Mode = 'Run', [switch]$Quiet, [string]$WarehouseApi = 'https://warehouseapi.huonganhgroup.vn/v1', [string]$Home2 = '')

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$VersionTool = 'aigate-warehouse 1.0'
$TaskName = 'AIGate Warehouse'
$HistDays = 183
$WindowDays = 7
$PageSize = 200
if ($Home2) { $Dir = $Home2 } else { $Dir = Join-Path $env:LOCALAPPDATA 'AIGateWarehouse' }
if (-not (Test-Path $Dir)) { New-Item -ItemType Directory -Path $Dir | Out-Null }
$LogFile = Join-Path $Dir 'nhat-ky.txt'
$StateFile = Join-Path $Dir 'trang-thai.json'
$Inv = [Globalization.CultureInfo]::InvariantCulture

function Say([string]$t) {
  $line = (Get-Date).ToString('dd/MM HH:mm:ss') + '  ' + $t
  if (-not $Quiet) { Write-Host $t }
  Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
}
# Ket qua lan chay cuoi cho bieu tuong canh dong ho doc (khong co khoa, khong co so dien thoai)
function Write-Last([bool]$ok, [string]$text) {
  $o = [ordered]@{ at = (Get-Date).ToString('o', $Inv); ok = $ok; text = $text }
  ConvertTo-Json -InputObject $o -Compress | Set-Content -LiteralPath (Join-Path $Dir 'lan-cuoi.json') -Encoding UTF8
}
function Trim-Log {
  try { $all = Get-Content -LiteralPath $LogFile -Encoding UTF8; if ($all.Count -gt 3000) { $all | Select-Object -Last 2000 | Set-Content -LiteralPath $LogFile -Encoding UTF8 } } catch {}
}

# ---------- luu khoa ma hoa (DPAPI) ----------
function Save-Secret([string]$name, [Security.SecureString]$sec) {
  ConvertFrom-SecureString -SecureString $sec | Set-Content -LiteralPath (Join-Path $Dir ($name + '.khoa')) -Encoding ASCII
}
function Read-Secret([string]$name) {
  $f = Join-Path $Dir ($name + '.khoa')
  if (-not (Test-Path $f)) { return $null }
  $sec = ConvertTo-SecureString (Get-Content -LiteralPath $f -Raw).Trim()
  $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}
function Load-State {
  if (Test-Path $StateFile) { try { return (Get-Content -LiteralPath $StateFile -Raw -Encoding UTF8 | ConvertFrom-Json) } catch {} }
  return [pscustomobject]@{}
}
function Save-State($st) { ConvertTo-Json -InputObject $st -Depth 4 | Set-Content -LiteralPath $StateFile -Encoding UTF8 }
function Get-Prop($o, [string]$n) { if ($null -eq $o) { return $null }; $p = $o.PSObject.Properties[$n]; if ($p) { return $p.Value }; return $null }
function Set-Prop($o, [string]$n, $v) { if ($o.PSObject.Properties[$n]) { $o.$n = $v } else { $o | Add-Member -NotePropertyName $n -NotePropertyValue $v } }

# ---------- ngay gio ----------
# Gio Warehouse la UTC (12:00Z = 19:00 Viet Nam). PS 7 tu doi chuoi ISO thanh DateTime, PS 5.1 de nguyen chuoi: xu ly ca hai.
function To-Iso($v) {
  if ($null -eq $v -or $v -eq '') { return '' }
  if ($v -is [datetime]) { return $v.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ', $Inv) }
  return [string]$v
}
function VnDay($v) {
  $s = To-Iso $v
  if (-not $s) { return '' }
  try { return [DateTimeOffset]::Parse($s, $Inv, [Globalization.DateTimeStyles]::AssumeUniversal).ToOffset([TimeSpan]::FromHours(7)).ToString('yyyy-MM-dd', $Inv) } catch { return '' }
}
function VnToday { return [DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(7)).ToString('yyyy-MM-dd', $Inv) }
function AddDay([string]$d, [int]$n) { return [DateTime]::ParseExact($d, 'yyyy-MM-dd', $Inv).AddDays($n).ToString('yyyy-MM-dd', $Inv) }
function IsoMinus([string]$iso, [double]$hours) {
  if (-not $iso) { return '' }
  return [DateTimeOffset]::Parse($iso, $Inv, [Globalization.DateTimeStyles]::AssumeUniversal).AddHours(-$hours).UtcDateTime.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', $Inv)
}

# ---------- goi API ----------
function Read-Utf8($resp) {
  $ms = $resp.RawContentStream; $ms.Position = 0
  return [Text.Encoding]::UTF8.GetString($ms.ToArray())
}
function Get-Json([string]$url, $headers) {
  $last = $null
  for ($i = 1; $i -le 3; $i++) {
    try { $r = Invoke-WebRequest -UseBasicParsing -Uri $url -Headers $headers -TimeoutSec 90; return (Read-Utf8 $r | ConvertFrom-Json) }
    catch {
      $last = $_
      $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch {}
      if ($code -ge 400 -and $code -lt 500) { break }
      Start-Sleep -Seconds (3 * $i)
    }
  }
  throw $last
}
function Post-Json([string]$url, $obj, $headers) {
  $json = ConvertTo-Json -InputObject $obj -Depth 8 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $r = Invoke-WebRequest -UseBasicParsing -Uri $url -Method Post -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 300
  return (Read-Utf8 $r | ConvertFrom-Json)
}
function Err-Text($e) {
  $code = 0; try { $code = [int]$e.Exception.Response.StatusCode } catch {}
  $msg = ''
  try { if ($e.ErrorDetails -and $e.ErrorDetails.Message) { $j = $e.ErrorDetails.Message | ConvertFrom-Json; $msg = [string]$j.error } } catch {}
  if (-not $msg) { $msg = $e.Exception.Message }
  return @{ code = $code; msg = $msg }
}

function Find-Token($o) {
  foreach ($p in $o.PSObject.Properties) {
    if ($p.Value -is [string] -and $p.Name -match 'token' -and $p.Value.Length -gt 20) { return $p.Value }
    if ($p.Value -is [psobject]) { $t = Find-Token $p.Value; if ($t) { return $t } }
  }
  return $null
}
function Login-Warehouse {
  $key = Read-Secret 'warehouse'
  if (-not $key -and -not $Quiet) {
    # chay thu truoc khi cai dat: hoi khoa, dung mot lan, khong luu
    $sec = Read-Host 'Dan khoa API Warehouse (chi dung lan nay, khong luu), chu khong hien ra' -AsSecureString
    $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
  }
  if (-not $key) { throw 'Chua co khoa Warehouse. Bam chuot phai bieu tuong AIGate Warehouse canh dong ho, chon Cai dat khoa.' }
  try {
    $body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @{ secretKey = $key } -Compress))
    $r = Invoke-WebRequest -UseBasicParsing -Uri "$WarehouseApi/auth/api_key_login" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 30
    $j = Read-Utf8 $r | ConvertFrom-Json
  } finally { $key = $null }
  $tok = Find-Token $j
  if (-not $tok) { throw 'Warehouse dang nhap duoc nhung khong tra token' }
  return @{ Authorization = "Bearer $tok" }
}

# Doc tung trang, moi moi truoc; dung khi ham $stop tra ve $true cho mot dong
function Read-Pages([string]$res, [string]$orderBy, [scriptblock]$stop, $wh, [int]$maxPages = 2000) {
  $out = New-Object System.Collections.Generic.List[object]
  $seen = @{}
  for ($page = 1; $page -le $maxPages; $page++) {
    $x = Get-Json "$WarehouseApi/$res/paginate?_page=$page&_limit=$PageSize&_orderBy=$orderBy" $wh
    $rows = @($x.data)
    $done = $false
    foreach ($row in $rows) {
      if ($stop -and (& $stop $row)) { $done = $true; break }
      $id = [string](Get-Prop $row 'id')
      if ($id -and $seen.ContainsKey($id)) { continue }
      if ($id) { $seen[$id] = 1 }
      $out.Add($row)
    }
    if (-not $Quiet -and ($page % 10 -eq 0)) { Write-Host ("   ... {0}: {1} dong" -f $res, $out.Count) }
    if ($done -or -not (Get-Prop $x '_hasNextPage') -or $rows.Count -eq 0) { break }
  }
  return ,$out
}

# Trang thai don nam trong du lieu tho Bravo (cot temp): lay DocStatus, khong co thi OrderStatus. Khong gui cot temp.
function Status-Of($row, $tally) {
  $t = Get-Prop $row 'temp'
  if ($t -is [string] -and $t.TrimStart().StartsWith('{')) { try { $t = $t | ConvertFrom-Json } catch { $t = $null } }
  $st = ''
  foreach ($n in 'DocStatus', 'OrderStatus', 'Status') {
    $v = $null
    if ($t -and -not ($t -is [string])) { $v = Get-Prop $t $n }
    if ($null -eq $v) { $v = Get-Prop $row $n }
    if ($null -ne $v -and [string]$v -ne '') {
      $k = $n + '=' + [string]$v
      if ($tally.ContainsKey($k)) { $tally[$k]++ } else { $tally[$k] = 1 }
      if (-not $st) { $st = [string]$v }
    }
  }
  return $st
}

# ---------- ten hang (luu tam tren may, doi moi ngay mot lan) ----------
function Load-Products($wh, $state, [bool]$force) {
  $f = Join-Path $Dir 'ten-hang.json'
  $at = Get-Prop $state 'productsAt'
  if (-not $force -and (Test-Path $f) -and $at -and ((Get-Date) - [datetime]::Parse($at, $Inv)).TotalHours -lt 20) {
    $h = @{}; (Get-Content -LiteralPath $f -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $h[$_.Name] = $_.Value }; return $h
  }
  $rows = Read-Pages 'wh_products' 'insertLatestAt:desc' $null $wh 200
  $h = @{}
  foreach ($p in $rows) {
    $name = [string](Get-Prop $p 'ProductName')
    if (-not $name) { continue }
    foreach ($k in 'ProductSku', 'ModelCode') { $c = [string](Get-Prop $p $k); if ($c -and -not $h.ContainsKey($c)) { $h[$c] = $name } }
  }
  ConvertTo-Json -InputObject $h -Compress | Set-Content -LiteralPath $f -Encoding UTF8
  Set-Prop $state 'productsAt' ((Get-Date).ToString('o', $Inv))
  return $h
}

# ---------- doc don hang ----------
function Order-Obj($o, $lines, [string]$st) {
  return [ordered]@{
    id = [string](Get-Prop $o 'id'); ref = [string](Get-Prop $o 'OrderRefNo'); docNo = [string](Get-Prop $o 'DocNoApp'); so = [string](Get-Prop $o 'AppOrderId')
    date = (To-Iso (Get-Prop $o 'DocDate')); cust = [string](Get-Prop $o 'CustomerCode'); staff = [string](Get-Prop $o 'SalesStaffCode')
    goods = (Get-Prop $o 'TotalGoodsAmount'); disc = (Get-Prop $o 'TotalDiscount'); total = (Get-Prop $o 'TotalAmount'); st = $st; lines = @($lines)
  }
}
function Line-Objs($d, $names) {
  $out = @()
  $code = [string](Get-Prop $d 'ProductCode')
  $name = $names[$code]; if (-not $name) { $name = $code }
  $gift = $false; $g = Get-Prop $d 'IsGift'; if ($g -eq $true -or [string]$g -eq '1' -or [string]$g -eq 'true') { $gift = $true }
  $out += [ordered]@{ code = $code; name = $name; qty = (Get-Prop $d 'Quantity'); price = (Get-Prop $d 'UnitPrice'); gift = $gift; wh = [string](Get-Prop $d 'WarehouseCode') }
  $gc = [string](Get-Prop $d 'GiftProductCode'); $gq = Get-Prop $d 'GiftQuantity'
  if ($gc -and $gq) { $gn = $names[$gc]; if (-not $gn) { $gn = $gc }; $out += [ordered]@{ code = $gc; name = $gn; qty = $gq; price = 0; gift = $true; wh = [string](Get-Prop $d 'WarehouseCode') } }
  return $out
}
# Doc dong hang cho cac don can: theo insertLatestAt moi truoc, dung khi qua don cu nhat can mot ngay
function Attach-Lines($orders, $wh, $names, [string]$since2) {
  $need = @{}
  $minIns = $null
  foreach ($o in $orders) {
    $k = [string](Get-Prop $o 'AppOrderId'); if (-not $k) { $k = 'id:' + [string](Get-Prop $o 'id') }
    $need[$k] = New-Object System.Collections.Generic.List[object]
    $ins = To-Iso (Get-Prop $o 'insertLatestAt'); if ($ins -and (-not $minIns -or $ins -lt $minIns)) { $minIns = $ins }
  }
  if (-not $orders.Count) { return @{} }
  $cut = IsoMinus $minIns 24
  $stopIns = { param($r) $v = To-Iso (Get-Prop $r 'insertLatestAt'); return ($cut -and $v -and $v -lt $cut) }.GetNewClosure()
  $rows = Read-Pages 'wh_sales_order_details' 'insertLatestAt:desc' $stopIns $wh
  $hit = 0
  foreach ($d in $rows) { $k = [string](Get-Prop $d 'AppOrderId'); if ($k -and $need.ContainsKey($k)) { foreach ($l in (Line-Objs $d $names)) { $need[$k].Add($l) }; $hit++ } }
  # dong hang cua don cu vua sua (insert cu, update moi)
  if ($since2) {
    $stopUpd = { param($r) $v = To-Iso (Get-Prop $r 'updateLatestAt'); return ($v -and $v -lt $since2) }.GetNewClosure()
    $rows2 = Read-Pages 'wh_sales_order_details' 'updateLatestAt:desc' $stopUpd $wh 200
    $seen = @{}; foreach ($d in $rows) { $seen[[string](Get-Prop $d 'id')] = 1 }
    foreach ($d in $rows2) { if ($seen.ContainsKey([string](Get-Prop $d 'id'))) { continue }; $k = [string](Get-Prop $d 'AppOrderId'); if ($k -and $need.ContainsKey($k)) { foreach ($l in (Line-Objs $d $names)) { $need[$k].Add($l) }; $hit++ } }
  }
  return $need
}
function Build-Orders($orders, $lines, $tally) {
  $out = New-Object System.Collections.Generic.List[object]
  foreach ($o in $orders) {
    $k = [string](Get-Prop $o 'AppOrderId'); if (-not $k) { $k = 'id:' + [string](Get-Prop $o 'id') }
    $ls = @(); if ($lines.ContainsKey($k)) { $ls = $lines[$k].ToArray() }
    $out.Add((Order-Obj $o $ls (Status-Of $o $tally)))
  }
  return ,$out
}

# ---------- cong no ----------
# Bang cong no theo tung luot Bravo (batchTime): lay luot day du gan nhat va cac luot nho sau do, chung tu nao lay ban moi nhat
function Read-Debts($wh, $state) {
  $fullMin = 300; $pf = Get-Prop $state 'debtFull'; if ($pf) { $fullMin = [math]::Max(100, [int]([int]$pf * 0.5)) }
  $batches = @{}; $order = New-Object System.Collections.Generic.List[string]
  $full = ''
  $rows = New-Object System.Collections.Generic.List[object]
  $orderBy = 'batchTime:desc'
  for ($page = 1; $page -le 600; $page++) {
    try { $x = Get-Json "$WarehouseApi/wh_customer_debt_reports/paginate?_page=$page&_limit=500&_orderBy=$orderBy" $wh }
    catch { if ($page -eq 1 -and $orderBy -eq 'batchTime:desc') { $orderBy = 'insertLatestAt:desc'; $page = 0; continue }; throw }
    $data = @($x.data); $stop = $false
    foreach ($r in $data) {
      $b = To-Iso (Get-Prop $r 'batchTime'); if (-not $b) { $b = (To-Iso (Get-Prop $r 'CreatedAt')); if ($b.Length -ge 13) { $b = $b.Substring(0, 13) } }
      if ($full -and $b -ne $full) { $stop = $true; break }
      if (-not $batches.ContainsKey($b)) { $batches[$b] = 0; $order.Add($b) }
      $batches[$b]++
      if (-not $full -and $batches[$b] -ge $fullMin) { $full = $b }
      $rows.Add($r)
    }
    if ($stop -or -not (Get-Prop $x '_hasNextPage') -or $data.Count -eq 0) { break }
  }
  # chung tu: ban o luot moi nhat thang (hang doc moi truoc nen gap truoc la moi nhat)
  $docs = @{}
  foreach ($r in $rows) {
    $key = [string](Get-Prop $r 'CustomerCode') + '|' + [string](Get-Prop $r 'DocNo')
    if (-not $docs.ContainsKey($key)) { $docs[$key] = $r }
  }
  $list = New-Object System.Collections.Generic.List[object]
  foreach ($r in $docs.Values) {
    $bal = Get-Prop $r 'CloseBal'; if (-not $bal) { continue }
    $list.Add([ordered]@{ code = [string](Get-Prop $r 'CustomerCode'); no = [string](Get-Prop $r 'DocNo'); date = (To-Iso (Get-Prop $r 'DocDate')); due = (To-Iso (Get-Prop $r 'DueDate')); bal = $bal })
  }
  if ($full) { Set-Prop $state 'debtFull' $batches[$full] }
  return @{ list = $list; batch = $(if ($order.Count) { $order[0] } else { '' }); full = $full; batches = $batches; order = $order; complete = [bool]$full }
}

# ---------- gui len AIGate ----------
function Push($obj, [bool]$dry) {
  if ($dry) { return $null }
  $url = (Get-Content -LiteralPath (Join-Path $Dir 'aigate.txt') -Raw).Trim().TrimEnd('/')
  $tok = Read-Secret 'aigate'
  if (-not $tok) { throw 'Chua co khoa gui AIGate. Bam chuot phai bieu tuong AIGate Warehouse canh dong ho, chon Cai dat khoa.' }
  $obj['tool'] = $VersionTool
  try { return (Post-Json "$url/api/wh/push" $obj @{ Authorization = "Bearer $tok" }) }
  catch {
    $e = Err-Text $_
    if ($e.code -eq 404) { throw 'AIGate chua co ban 0.48.0 (khong co cho nhan so). Anh bam Cap nhat tren AIGate.' }
    if ($e.code -eq 401) { throw 'Khoa gui AIGate khong dung. Anh tao khoa moi o Quan tri > Giao viec roi dan lai o Cai dat khoa.' }
    throw ('AIGate tu choi: ' + $e.msg)
  } finally { $tok = $null }
}

# ---------- mot luot lay so ----------
function Run-Sync([bool]$dry) {
  $state = Load-State
  $report = New-Object System.Collections.Generic.List[string]
  function Note([string]$t) { Say $t; $report.Add($t) }
  $today = VnToday
  $started = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ', $Inv)
  try { $wh = Login-Warehouse }
  catch {
    $e = Err-Text $_
    if ($e.code -eq 0) { Say ('Khong vao duoc Warehouse (chua bat VPN hoac mang yeu): ' + $e.msg); if (-not $dry) { Write-Last $false 'vpn' }; return $false }
    Say ('Warehouse tu choi khoa (ma loi ' + $e.code + '): ' + $e.msg); if (-not $dry) { Write-Last $false ('khoa:' + $e.code) }; return $false
  }
  Note ('Dang nhap Warehouse: duoc. Ngay ' + $today + $(if ($dry) { ' (CHAY THU, khong gui len AIGate)' } else { '' }))

  # 1. khach: lan dau doc het, sau do chi khach vua sua
  $custSince = $(if ($dry) { '' } else { IsoMinus (Get-Prop $state 'custAt') 2 })
  $stopC = { param($r) $v = To-Iso (Get-Prop $r 'updateLatestAt'); return ($custSince -and $v -and $v -lt $custSince) }.GetNewClosure()
  $custs = Read-Pages 'wh_customers' 'updateLatestAt:desc' $stopC $wh
  $cl = New-Object System.Collections.Generic.List[object]
  foreach ($c in $custs) { $code = [string](Get-Prop $c 'CustomerCode'); if (-not $code) { continue }; $cl.Add([ordered]@{ code = $code; name = [string](Get-Prop $c 'CustomerName'); staff = [string](Get-Prop $c 'SalesStaffCode'); region = [string](Get-Prop $c 'RegionCode'); tier = [string](Get-Prop $c 'TierCode'); status = (Get-Prop $c 'Status') }) }
  Note ('Khach: doc ' + $cl.Count + ' khach' + $(if ($custSince) { ' vua sua' } else { ' (ca danh sach)' }))
  for ($i = 0; $i -lt $cl.Count; $i += 5000) {
    $part = $cl.GetRange($i, [math]::Min(5000, $cl.Count - $i)).ToArray()
    $r = Push ([ordered]@{ part = 'khach'; customers = $part }) $dry
    if ($r) { Note ('   AIGate nhan: them ' + $r.customers.added + ', cap nhat ' + $r.customers.updated) }
  }

  # 2. don hang
  $names = Load-Products $wh $state $false
  Note ('Ten hang: ' + $names.Count + ' ma')
  $full = $dry -or -not (Get-Prop $state 'ordersFullAt')
  $from = $(if ($full) { AddDay $today (-$HistDays) } else { AddDay $today (-$WindowDays) })
  $stopD = { param($r) $d = VnDay (Get-Prop $r 'DocDate'); return ($d -and $d -lt $from) }.GetNewClosure()
  $orders = Read-Pages 'wh_sales_orders' 'DocDate:desc' $stopD $wh
  # don cu hon khung ngay nhung vua sua tu lan truoc
  $extras = New-Object System.Collections.Generic.List[object]
  $editSince = ''
  if (-not $full -and (Get-Prop $state 'lastRun')) {
    $editSince = IsoMinus (Get-Prop $state 'lastRun') 2
    $stopU = { param($r) $v = To-Iso (Get-Prop $r 'updateLatestAt'); return ($v -and $v -lt $editSince) }.GetNewClosure()
    $ed = Read-Pages 'wh_sales_orders' 'updateLatestAt:desc' $stopU $wh 100
    $inWin = @{}; foreach ($o in $orders) { $inWin[[string](Get-Prop $o 'id')] = 1 }
    $histFrom = AddDay $today (-$HistDays)
    foreach ($o in $ed) { $d = VnDay (Get-Prop $o 'DocDate'); if (-not $inWin.ContainsKey([string](Get-Prop $o 'id')) -and $d -and $d -ge $histFrom) { $extras.Add($o) } }
  }
  $all = New-Object System.Collections.Generic.List[object]; foreach ($o in $orders) { $all.Add($o) }; foreach ($o in $extras) { $all.Add($o) }
  Note ('Don hang tu ' + $from + ': ' + $orders.Count + ' don' + $(if ($extras.Count) { ', them ' + $extras.Count + ' don cu vua sua' } else { '' }))
  $lines = Attach-Lines $all $wh $names $editSince
  $tally = @{}
  $built = Build-Orders $all $lines $tally
  $noLine = 0; $soRef = 0; $soDoc = 0; $soApp = 0; $latest = ''
  foreach ($o in $built) {
    if (-not $o.lines.Count) { $noLine++ }
    if ($o.ref -match '^[A-Za-z]{1,5}\d{1,2}/\d{2}-\d+$') { $soRef++ }; if ($o.docNo -match '^[A-Za-z]{1,5}\d{1,2}/\d{2}-\d+$') { $soDoc++ }; if ($o.so -match '^[A-Za-z]{1,5}\d{1,2}/\d{2}-\d+$') { $soApp++ }
    $d = VnDay $o.date; if ($d -gt $latest) { $latest = $d }
  }
  Note ('   Co dong hang: ' + ($built.Count - $noLine) + ' don, chua thay dong hang: ' + $noLine + ' don. Don moi nhat ngay ' + $latest)
  Note ('   Ma don dang SO: cot OrderRefNo ' + $soRef + ', DocNoApp ' + $soDoc + ', AppOrderId ' + $soApp)
  $tl = ($tally.Keys | Sort-Object | ForEach-Object { $_ + ': ' + $tally[$_] }) -join '; '
  Note ('   Trang thai don (du lieu tho Bravo): ' + $(if ($tl) { $tl } else { 'khong thay cot trang thai' }))
  $counts = @{}; foreach ($o in $built) { $k = $(if ($o.st) { $o.st } else { '(trong)' }); if ($counts.ContainsKey($k)) { $counts[$k]++ } else { $counts[$k] = 1 } }
  # gui tung thang (khung ngay day du), don cu vua sua gui rieng (khong khung ngay)
  $inWinIds = @{}; foreach ($o in $orders) { $inWinIds[[string](Get-Prop $o 'id')] = 1 }
  $byMonth = [ordered]@{}
  foreach ($o in $built) { if (-not $inWinIds.ContainsKey($o.id)) { continue }; $m = (VnDay $o.date).Substring(0, 7); if (-not $byMonth.Contains($m)) { $byMonth[$m] = New-Object System.Collections.Generic.List[object] }; $byMonth[$m].Add($o) }
  $months = @(); $m = $from.Substring(0, 7); while ($m -le $today.Substring(0, 7)) { $months += $m; $m = ([DateTime]::ParseExact($m + '-01', 'yyyy-MM-dd', $Inv)).AddMonths(1).ToString('yyyy-MM', $Inv) }
  $first = $true
  foreach ($m in $months) {
    $wf = $m + '-01'; if ($wf -lt $from) { $wf = $from }
    $wt = ([DateTime]::ParseExact($m + '-01', 'yyyy-MM-dd', $Inv)).AddMonths(1).AddDays(-1).ToString('yyyy-MM-dd', $Inv); if ($wt -gt $today) { $wt = $today }
    $list = @(); if ($byMonth.Contains($m)) { $list = $byMonth[$m].ToArray() }
    $body = [ordered]@{ part = 'don ' + $m; window = [ordered]@{ from = $wf; to = $wt; complete = $true }; orders = $list }
    if ($first) { $body['statusCounts'] = $counts; $first = $false }
    $r = Push $body $dry
    if ($r) { Note ('   ' + $m + ': AIGate nhan ' + $r.orders.orders + ' don, bo ' + $r.orders.dropped + ' don da huy hoac khong con') }
  }
  if ($extras.Count) {
    $ex = @($built | Where-Object { -not $inWinIds.ContainsKey($_.id) })
    $r = Push ([ordered]@{ part = 'don sua'; orders = $ex }) $dry
    if ($r) { Note ('   Don cu vua sua: AIGate nhan ' + $r.orders.orders) }
  }

  # 3. cong no
  $dbt = Read-Debts $wh $state
  $byCust = @{}; foreach ($x in $dbt.list) { if ($byCust.ContainsKey($x.code)) { $byCust[$x.code] += [double]$x.bal } else { $byCust[$x.code] = [double]$x.bal } }
  $tot = 0; foreach ($v in $byCust.Values) { if ($v -gt 0) { $tot += $v } }
  Note ('Cong no: ' + $dbt.list.Count + ' chung tu con no, ' + $byCust.Count + ' khach, tong ' + ('{0:N0}' -f $tot) + 'd')
  Note ('   Cac luot Bravo da doc: ' + (($dbt.order | Select-Object -First 6 | ForEach-Object { $_ + ' (' + $dbt.batches[$_] + ' dong)' }) -join ', ') + $(if ($dbt.full) { '. Luot day du: ' + $dbt.full } else { '. CHUA thay luot day du, khong gui cong no lan nay' }))
  if ($dry) {
    $top = $byCust.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 3
    foreach ($t in $top) { Note ('   Doi chieu thu: khach ' + $t.Key + ' no ' + ('{0:N0}' -f $t.Value) + 'd') }
  }
  if ($dbt.complete) {
    $r = Push ([ordered]@{ part = 'congno'; debts = [ordered]@{ batch = $dbt.batch; full = $dbt.full; list = $dbt.list.ToArray() } }) $dry
    if ($r) { Note ('   AIGate nhan cong no ' + $r.debts.customers + ' khach') }
  }

  if (-not $dry) {
    Write-Last $true ('' + $built.Count + ' don, ' + $cl.Count + ' khach, cong no ' + $byCust.Count + ' khach; don moi nhat ' + $latest)
    Set-Prop $state 'lastRun' $started
    Set-Prop $state 'custAt' $started
    if ($full) { Set-Prop $state 'ordersFullAt' $started }
    Save-State $state
  }
  if ($dry) {
    $desk = [Environment]::GetFolderPath('Desktop'); if (-not $desk -or -not (Test-Path $desk)) { $desk = $Dir }
    $out = Join-Path $desk 'ket-qua-warehouse-chay-thu.txt'
    $report | Set-Content -LiteralPath $out -Encoding UTF8
    Write-Host ''
    Write-Host ('XONG. Bao cao luu o ' + $out + '. Gui file do cho An (khong co khoa, khong co so dien thoai).')
  }
  return $true
}

# ---------- cai dat ----------
function Ask-Secret([string]$prompt) { return (Read-Host $prompt -AsSecureString) }
function Setup {
  Write-Host 'CAI DAT LAY SO WAREHOUSE TU DONG CHO AIGATE'
  Write-Host 'Chuong trinh chi DOC Warehouse, khong sua gi. Khoa luu ma hoa, chi tai khoan Windows nay doc duoc.'
  Write-Host ''
  $me = $PSCommandPath
  $dest = Join-Path $Dir 'AIGateWarehouse.ps1'
  if ($me -and ((Resolve-Path $me).Path -ne $dest)) { Copy-Item -LiteralPath $me -Destination $dest -Force }
  $url = Read-Host 'Dia chi AIGate (Enter de dung https://ai.workshub.cloud)'
  if (-not $url) { $url = 'https://ai.workshub.cloud' }
  if ($url -notmatch '^https://') { Write-Host 'Dia chi phai bat dau bang https://'; return }
  Set-Content -LiteralPath (Join-Path $Dir 'aigate.txt') -Value $url.Trim() -Encoding ASCII
  Save-Secret 'aigate' (Ask-Secret 'Dan khoa gui (tao o AIGate > Quan tri > Giao viec), chu khong hien ra')
  Save-Secret 'warehouse' (Ask-Secret 'Dan khoa API Warehouse, chu khong hien ra')
  # lich chay: moi ngay tu 8h, cu 60 phut mot lan, den 21h05; chi chay khi anh dang dang nhap Windows
  $act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $dest + '" -Mode Run -Quiet')
  $trg = New-ScheduledTaskTrigger -Daily -At '08:00'
  $rep = New-ScheduledTaskTrigger -Once -At '08:00' -RepetitionInterval (New-TimeSpan -Minutes 60) -RepetitionDuration (New-TimeSpan -Hours 13 -Minutes 5)
  $trg.Repetition = $rep.Repetition
  $set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 50) -MultipleInstances IgnoreNew
  $pri = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Action $act -Trigger $trg -Settings $set -Principal $pri -Description 'AIGate: doc so Warehouse (chi doc) moi gio 8h-21h va gui len AIGate' -Force | Out-Null
  Write-Host ''
  Write-Host 'Da tao lich chay moi gio tu 8h den 21h. Bay gio lay so 6 thang lan dau (vai phut)...'
  Write-Host ''
  Run-Sync $false | Out-Null
}
function Remove-All {
  try { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false } catch {}
  foreach ($f in 'aigate.khoa', 'warehouse.khoa', 'trang-thai.json') { $p = Join-Path $Dir $f; if (Test-Path $p) { Remove-Item -LiteralPath $p -Force } }
  Write-Host 'Da go lich chay va xoa khoa da luu tren may nay.'
}

# ---------- chay ----------
$lock = Join-Path $Dir 'dang-chay.lock'
if ($Mode -in @('Run', 'Dry')) {
  if ((Test-Path $lock) -and ((Get-Date) - (Get-Item $lock).LastWriteTime).TotalMinutes -lt 50) { Say 'Luot truoc chua xong, bo qua luot nay.'; exit 0 }
  Set-Content -LiteralPath $lock -Value $PID
}
try {
  switch ($Mode) {
    'Setup' { Setup }
    'Run' { $ok = Run-Sync $false; if (-not $ok -and -not $Quiet) { Write-Host 'Chua lay duoc so lan nay.' } }
    'Dry' { Run-Sync $true | Out-Null }
    'Remove' { Remove-All }
    default { Write-Host 'Mode: Setup | Run | Dry | Remove' }
  }
} catch {
  Say ('LOI: ' + $_.Exception.Message)
  if ($Mode -eq 'Run') { try { Write-Last $false ('loi:' + $_.Exception.Message) } catch {} }
  if (-not $Quiet) { Write-Host ('Chi tiet: ' + $_.ScriptStackTrace) }
} finally {
  if (Test-Path $lock) { Remove-Item -LiteralPath $lock -Force -ErrorAction SilentlyContinue }
  Trim-Log
}
