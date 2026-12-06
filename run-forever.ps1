$ErrorActionPreference = "SilentlyContinue"
# The dev folder this script lives in (the AgentStudio scheduled task runs it from there).
$dev = if ($env:AGENT_STUDIO_DIR) { $env:AGENT_STUDIO_DIR } else { $PSScriptRoot }
Set-Location $dev
$logDir = "$dev\data\logs"
New-Item -ItemType Directory -Force $logDir | Out-Null

# WSL stops the Ubuntu distro ~30 s after its last wsl.exe session ends, which takes down WireGuard,
# the agent-studio-forward relay and SearXNG (example.org and web search). A hidden, idle session
# keeps it running. It is restarted if it ends (e.g. after "wsl --shutdown").
$script:lastWslHeal = [DateTime]::MinValue
$script:hasWslForwarder = $null
function Ensure-WslKeepalive {
    if ($null -eq $script:hasWslForwarder) {
        if ($env:AGENT_STUDIO_WSL_KEEPALIVE -eq '1') {
            $script:hasWslForwarder = $true
        } else {
            $wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
            $script:hasWslForwarder = [bool]($wsl -and (& wsl.exe -d Ubuntu -- systemctl list-unit-files agent-studio-forward.service 2>$null | Select-String 'agent-studio-forward'))
        }
    }
    if (-not $script:hasWslForwarder) { return }
    $alive = Get-CimInstance Win32_Process -Filter "Name='wsl.exe'" | Where-Object { $_.CommandLine -match 'AGENT_STUDIO_KEEPALIVE' }
    if (-not $alive) {
        Start-Process -FilePath "wsl.exe" -ArgumentList "-d Ubuntu --exec /usr/bin/env AGENT_STUDIO_KEEPALIVE=1 sleep infinity" -WindowStyle Hidden | Out-Null
        $script:lastWslHeal = [DateTime]::MinValue
    }
    if (((Get-Date) - $script:lastWslHeal).TotalSeconds -ge 60) {
        $script:lastWslHeal = Get-Date
        & wsl.exe -d Ubuntu -- systemctl is-active wg-quick@wg0 agent-studio-forward 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) {
            & wsl.exe -d Ubuntu -u root -- systemctl restart wg-quick@wg0 agent-studio-forward 2>$null | Out-Null
            "$(Get-Date -Format s) restarted WSL forwarding (wg-quick@wg0, agent-studio-forward)" | Add-Content "$logDir\release.log"
        }
    }
}

# Which version to run (scripts/release.mjs): the installed release named in
# %USERPROFILE%\AgentStudio\current.json if its code is exactly as tested, else the previous release
# or this dev folder. It also switches back after a weekly self-test that found regressions.
function Get-RunDir {
    $dir = & node.exe "$dev\scripts\release.mjs" check 2>$null | Select-Object -Last 1
    if (-not $dir -or -not (Test-Path "$dir\server\index.js")) { $dir = $dev }
    return $dir
}

$proc = $null
$running = $null
$selftest = "$dev\data\selftest.json"
$selftestSeen = (Get-Item $selftest).LastWriteTime
while ($true) {
    Ensure-WslKeepalive

    # A new weekly self-test result may switch versions: restart into the chosen one.
    $st = (Get-Item $selftest).LastWriteTime
    if ($proc -and -not $proc.HasExited -and $st -ne $selftestSeen) {
        $selftestSeen = $st
        if ((Get-RunDir) -ne $running) { Stop-Process -Id $proc.Id -Force; $proc.WaitForExit(10000) | Out-Null }
    }

    if (-not $proc -or $proc.HasExited) {
        if ($proc) {
            # Clean up an orphaned llama-server after Node exited
            Stop-Process -Name "llama-server" -Force -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 2
        }
        # Keep the last 5 logs.
        Get-ChildItem $logDir -Filter "server-*.log" | Sort-Object LastWriteTime -Descending | Select-Object -Skip 5 | Remove-Item -Force
        $stamp = Get-Date -Format "yyyyMMdd-HHmmss"

        # Launch Ruvo (the chosen version; data and logs are shared)
        $running = Get-RunDir
        "$(Get-Date -Format s) starting $running" | Add-Content "$logDir\release.log"
        $proc = Start-Process -FilePath "node.exe" -ArgumentList "server/index.js" -WorkingDirectory $running -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput "$logDir\server-$stamp.log" -RedirectStandardError "$logDir\server-$stamp.err.log"
    }
    $proc.WaitForExit(30000) | Out-Null
}
