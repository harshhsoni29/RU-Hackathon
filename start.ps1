# Starts the game on port 5173 and opens it.
# Ctrl+C stops it. Run it with start.bat, or:  powershell -ExecutionPolicy Bypass -File start.ps1

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js is required but was not found. Get it from https://nodejs.org' -ForegroundColor Red
    exit 1
}

function Test-PortBusy([int]$port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); return $true } catch { return $false } finally { $client.Close() }
}
if (Test-PortBusy 5173) {
    Write-Host 'Port 5173 is already in use. Stop whatever is using it and try again.' -ForegroundColor Red
    exit 1
}

$web = $null
try {
    $env:PORT = '5173'
    $web = Start-Process node -ArgumentList 'server.mjs' `
        -WorkingDirectory (Join-Path $root 'fly-poker') -NoNewWindow -PassThru

    Start-Sleep -Seconds 2
    $url = 'http://127.0.0.1:5173/'
    Write-Host ''
    Write-Host "Full Houseflies is running at $url" -ForegroundColor Green
    Write-Host 'Press Ctrl+C to stop.'
    Start-Process $url

    # Exit (and clean up) as soon as the server dies.
    while (-not $web.HasExited) { Start-Sleep -Seconds 1 }
}
finally {
    Write-Host ''
    Write-Host 'Shutting down...'
    if ($web -and -not $web.HasExited) { & taskkill /PID $web.Id /T /F *> $null }
}
