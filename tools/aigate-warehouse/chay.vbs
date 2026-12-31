' AIGate Warehouse: mo bieu tuong canh dong ho, khong hien cua so PowerShell
Dim fso, sh, dir
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
Dim extra
extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "mo" Then extra = " -Open"
End If
' mo tu menu Start / sau khi cai: tu mo bang dieu khien khi chuong trinh nen san sang; luc mo may (khong co "mo") thi chi hien bieu tuong
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File """ & dir & "\AIGateTray.ps1""" & extra, 0, False
