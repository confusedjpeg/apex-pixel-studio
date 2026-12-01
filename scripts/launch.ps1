# One-click launcher for Apex Pixel Studio:
# cleanly stops any old daemon on the port, starts auto-reloading server, and opens the browser.
param(
    [switch]$NoBrowser,
    [int]$Port = 8765
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$ServerDir = Join-Path $Root "server"
$WebDir = Join-Path $Root "web"
$ServerPython = Join-Path $ServerDir ".venv\Scripts\python.exe"
$WebDist = Join-Path $WebDir "dist\index.html"

function Stop-PortProcess([int]$TargetPort) {
    $conns = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { return }
    $pids = $conns | Select-Object -ExpandProperty OwningProcess -Unique | Where-Object { $_ -and $_ -ne $PID }
    foreach ($procId in $pids) {
        Write-Host "==> Stopping previous process (PID $procId) on port $TargetPort..." -ForegroundColor Yellow
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
    for ($i = 0; $i -lt 15; $i++) {
        $still = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue
        if (-not $still) { break }
        Start-Sleep -Milliseconds 200
    }
}

if (-not (Test-Path $ServerPython)) {
    Write-Host "==> First-time setup: creating Python venv & installing dependencies..." -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "setup.ps1")
}

if (-not (Test-Path $WebDist)) {
    Write-Host "==> Building Web Studio UI..." -ForegroundColor Cyan
    Set-Location $WebDir
    npm run build
}

Stop-PortProcess -TargetPort $Port

$Url = "http://127.0.0.1:$Port"
$BrowserJob = $null
if (-not $NoBrowser) {
    $BrowserJob = Start-Job -ScriptBlock {
        param($TargetUrl)
        for ($i = 0; $i -lt 30; $i++) {
            try {
                $null = Invoke-RestMethod "$TargetUrl/api/v1/status" -TimeoutSec 1
                Start-Process $TargetUrl
                return
            } catch {
                Start-Sleep -Milliseconds 400
            }
        }
    } -ArgumentList $Url
}

Write-Host "==> Starting Apex Pixel Studio (auto-reload) at $Url" -ForegroundColor Green
Write-Host "    Keep this window open while using the panel (Ctrl+C to stop)." -ForegroundColor DarkGray

try {
    $env:APEX_PORT = "$Port"
    Set-Location $ServerDir
    & $ServerPython -m apex_studio serve --reload
} finally {
    if ($BrowserJob) {
        Stop-Job $BrowserJob -ErrorAction SilentlyContinue
        Remove-Job $BrowserJob -ErrorAction SilentlyContinue
    }
}
