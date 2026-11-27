# One-time local environment setup for Apex Pixel Studio (Windows PowerShell)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "==> Setting up Python daemon in server\.venv" -ForegroundColor Cyan
Set-Location (Join-Path $Root "server")
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"

Write-Host "==> Installing Web Studio dependencies in web\" -ForegroundColor Cyan
Set-Location (Join-Path $Root "web")
npm install

Write-Host "==> Setup complete! Run .\scripts\dev.ps1 to start Apex Pixel Studio." -ForegroundColor Green
