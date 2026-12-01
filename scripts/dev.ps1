# Launches the auto-reloading Python BLE daemon (127.0.0.1:8765) and Vite Web Studio (localhost:5173) together.
param(
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ServerPython = Join-Path $Root "server\.venv\Scripts\python.exe"

function Stop-PortProcess([int]$TargetPort) {
    $conns = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { return }
    $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -and $_ -ne $PID }
    foreach ($procId in $pids) {
        Write-Host "==> Stopping previous process (PID $procId) on port $TargetPort..." -ForegroundColor Yellow
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path $ServerPython)) {
    Write-Host "Virtual environment not found. Running setup.ps1 first..." -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "setup.ps1")
}

Stop-PortProcess -TargetPort 8765
Stop-PortProcess -TargetPort 5173

Write-Host "==> Starting Apex Pixel Studio daemon (auto-reload) on http://127.0.0.1:8765" -ForegroundColor Cyan
$DaemonJob = Start-Job -ScriptBlock {
    param($Py, $Dir)
    Set-Location $Dir
    & $Py -m apex_studio serve --reload
} -ArgumentList $ServerPython, (Join-Path $Root "server")

$BrowserJob = $null
if (-not $NoBrowser) {
    $BrowserJob = Start-Job -ScriptBlock {
        for ($i = 0; $i -lt 30; $i++) {
            try {
                $res = Invoke-WebRequest "http://localhost:5173" -UseBasicParsing -TimeoutSec 1
                if ($res.StatusCode -eq 200) {
                    Start-Process "http://localhost:5173"
                    return
                }
            } catch {
                Start-Sleep -Milliseconds 400
            }
        }
    }
}

try {
    Start-Sleep -Seconds 1
    Write-Host "==> Starting Web Studio on http://localhost:5173 (Ctrl+C to stop both)" -ForegroundColor Green
    Set-Location (Join-Path $Root "web")
    npm run dev
} finally {
    Write-Host "`n==> Stopping daemon..." -ForegroundColor Yellow
    if ($BrowserJob) {
        Stop-Job $BrowserJob -ErrorAction SilentlyContinue
        Remove-Job $BrowserJob -ErrorAction SilentlyContinue
    }
    Stop-Job $DaemonJob -ErrorAction SilentlyContinue
    Remove-Job $DaemonJob -ErrorAction SilentlyContinue
}
