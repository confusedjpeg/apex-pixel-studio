# Optional helper: creates a Desktop shortcut to "Launch Apex Studio.bat"
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Target = Join-Path $Root "Launch Apex Studio.bat"
$Desktop = [Environment]::GetFolderPath("Desktop")
$ShortcutPath = Join-Path $Desktop "Apex Pixel Studio.lnk"

$Shell = New-Object -ComObject WScript.Shell
$Shortcut = $Shell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = $Target
$Shortcut.WorkingDirectory = $Root
$Shortcut.Description = "Launch Apex Pixel Studio (BLE Daemon + Web UI)"
$Shortcut.Save()

Write-Host "==> Desktop shortcut created: $ShortcutPath" -ForegroundColor Green
