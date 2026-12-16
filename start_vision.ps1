<#
.SYNOPSIS
    Launch Scorpion Vision // Voight-Kampff locally on bare metal (FastAPI + Uvicorn).
.PARAMETER Port
    Local port to bind (default: 8765). Checks for port conflicts before starting.
#>
param(
    [int]$Port = 8765
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$existing = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($existing) {
    $procId = $existing[0].OwningProcess
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    throw "Port $Port is already in use by PID $procId ($($proc.ProcessName)). Stop it or pass -Port <other>."
}

Write-Host ">>> Starting SCORPION VISION // VOIGHT-KAMPFF on http://127.0.0.1:$Port" -ForegroundColor Yellow
& python -m uvicorn backend.main:app --host 127.0.0.1 --port $Port
