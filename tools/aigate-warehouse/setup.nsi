; Bộ cài AIGate Warehouse (0.48.0). Dựng trên Linux: makensis -INPUTCHARSET UTF8 setup.nsi
; Cài cho riêng tài khoản Windows đang dùng (không cần quyền quản trị máy), tự chạy khi đăng nhập Windows.
Unicode true
!include "MUI2.nsh"

!define APP "AIGate Warehouse"
!define VER "2.0.0"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AIGateWarehouse"
Name "${APP}"
OutFile "AIGate-Warehouse-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\AIGate Warehouse"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "AIGate Warehouse - lấy số Warehouse gửi lên AIGate"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "Việt Tuấn - Hương Anh"

!define MUI_ICON "aigate.ico"
!define MUI_UNICON "aigate.ico"
!define MUI_WELCOMEPAGE_TITLE "Cài AIGate Warehouse"
!define MUI_WELCOMEPAGE_TEXT "Chương trình chỉ đọc Warehouse, không sửa gì trên Warehouse.$\r$\n$\r$\nMỗi giờ từ 8h đến 21h (khi máy mở và có VPN), nó chép đủ dữ liệu Warehouse về thư mục Desktop\Công việc\Warehouse trên máy anh (không lưu số CCCD). Anh chọn trên bảng điều khiển loại nào được đẩy lên AIGate; số điện thoại, địa chỉ không bao giờ được đẩy lên.$\r$\n$\r$\nSau khi cài, chương trình tự chạy mỗi lần anh mở máy. Bấm đúp chữ A cạnh đồng hồ để mở bảng điều khiển."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Mở AIGate Warehouse ngay"
!define MUI_FINISHPAGE_RUN_FUNCTION RunApp
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"

Function RunApp
  Exec '"$WINDIR\System32\wscript.exe" "$INSTDIR\chay.vbs"'
FunctionEnd

Section "Cài đặt"
  SetOutPath "$INSTDIR"
  ; bản cũ đang chạy thì dừng trước khi chép đè
  IfFileExists "$INSTDIR\dung.ps1" 0 +2
    nsExec::Exec '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\dung.ps1"'
  Delete "$INSTDIR\AIGateWarehouse.ps1"
  File "AIGateTray.ps1"
  SetOutPath "$INSTDIR\app"
  File "app\main.mjs"
  File "app\dashboard.html"
  File "app\dashboard.js"
  SetOutPath "$INSTDIR\node"
  File "node\node.exe"
  File "node\LICENSE"
  SetOutPath "$INSTDIR"
  File "chay.vbs"
  File "dung.ps1"
  File "aigate.ico"
  File "HUONG-DAN.txt"
  WriteUninstaller "$INSTDIR\Go-cai-dat.exe"
  ; tự chạy khi đăng nhập Windows
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AIGate Warehouse" '"$WINDIR\System32\wscript.exe" "$INSTDIR\chay.vbs"'
  CreateShortcut "$SMPROGRAMS\AIGate Warehouse.lnk" "$WINDIR\System32\wscript.exe" '"$INSTDIR\chay.vbs"' "$INSTDIR\aigate.ico"
  CreateShortcut "$DESKTOP\AIGate Warehouse.lnk" "$WINDIR\System32\wscript.exe" '"$INSTDIR\chay.vbs"' "$INSTDIR\aigate.ico"
  ; hiện trong Cài đặt > Ứng dụng để gỡ
  WriteRegStr HKCU "${KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${KEY}" "Publisher" "AIGate"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\aigate.ico"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Go-cai-dat.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  ; dừng chương trình, xóa khóa đã lưu và lịch chạy cũ
  nsExec::Exec '"$WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\dung.ps1" -Uninstall'
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AIGate Warehouse"
  DeleteRegKey HKCU "${KEY}"
  Delete "$SMPROGRAMS\AIGate Warehouse.lnk"
  Delete "$DESKTOP\AIGate Warehouse.lnk"
  Delete "$INSTDIR\AIGateWarehouse.ps1"
  Delete "$INSTDIR\AIGateTray.ps1"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\node"
  Delete "$INSTDIR\chay.vbs"
  Delete "$INSTDIR\dung.ps1"
  Delete "$INSTDIR\aigate.ico"
  Delete "$INSTDIR\HUONG-DAN.txt"
  Delete "$INSTDIR\Go-cai-dat.exe"
  RMDir "$INSTDIR"
SectionEnd
