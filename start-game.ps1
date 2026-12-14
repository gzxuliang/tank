# 坦克大战本地启动脚本（Windows PowerShell 5.1）
# 用法：powershell -ExecutionPolicy Bypass -File start-game.ps1 [-Port 8000]
param(
    [int]$Port = 0
)

Set-Location $PSScriptRoot

# 确定起始端口：优先命令参数 -Port，其次环境变量 PORT，默认 8000
$startPort = 8000
if ($Port -gt 0) {
    $startPort = $Port
} elseif ($env:PORT -and ($env:PORT -match '^\d+$')) {
    $startPort = [int]$env:PORT
}

function Test-PortAvailable {
    param([int]$TestPort)
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $TestPort)
        $listener.Start()
        return $true
    } catch {
        return $false
    } finally {
        if ($listener) { $listener.Stop() }
    }
}

$selectedPort = $startPort
$maxTries = 50
$found = $false
for ($i = 0; $i -lt $maxTries; $i++) {
    $candidate = $startPort + $i
    if (Test-PortAvailable -TestPort $candidate) {
        $selectedPort = $candidate
        $found = $true
        break
    }
}

if (-not $found) {
    Write-Host "错误：端口 $startPort 至 $($startPort + $maxTries - 1) 均已被占用，请释放端口或通过 -Port 指定其他端口。" -ForegroundColor Red
    Read-Host "Press Enter to close"
    exit 1
}

if ($selectedPort -ne $startPort) {
    Write-Host "提示：端口 $startPort 已被占用，已自动切换至可用端口 $selectedPort" -ForegroundColor Yellow
}

$env:PORT = "$selectedPort"
$url = "http://localhost:$selectedPort"

Write-Host "Starting Tank Battle server..."
Write-Host "Open: $url"
Write-Host "LAN play: http://<this-machine-ip>:$selectedPort"
Write-Host "Press Ctrl+C to stop the server"

Start-Process $url
node server/server.js

Write-Host ""
Write-Host "Server stopped."
Read-Host "Press Enter to close"