# Launches the Python BLE daemon (127.0.0.1:8765) and Vite Web Studio (localhost:5173) together.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ServerPython = Join-Path $Root "server\.venv\Scripts\python.exe"

if (-not (Test-Path $ServerPython)) {
    Write-Host "Virtual environment not found. Running setup.ps1 first..." -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "setup.ps1")
}

Write-Host "==> Starting Apex Pixel Studio daemon on http://127.0.0.1:8765" -ForegroundColor Cyan
$DaemonJob = Start-Job -ScriptBlock {
    param($Py, $Dir)
    Set-Location $Dir
    & $Py -m apex_studio serve
} -ArgumentList $ServerPython, (Join-Path $Root "server")

try {
    Start-Sleep -Seconds 1
    Write-Host "==> Starting Web Studio on http://localhost:5173 (Ctrl+C to stop both)" -ForegroundColor Green
    Set-Location (Join-Path $Root "web")
    npm run dev
} finally {
    Write-Host "`n==> Stopping daemon..." -ForegroundColor Yellow
    Stop-Job $DaemonJob -ErrorAction SilentlyContinue
    Remove-Job $DaemonJob -ErrorAction SilentlyContinue
}
