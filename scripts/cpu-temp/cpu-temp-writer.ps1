# Writes the CPU temperature, and only that, to C:\ProgramData\AgentStudioCpuTemp\cpu-temp.json every
# 30 seconds: {"c":61.3,"sensor":"Core (Tctl/Tdie)","at":"2026-10-22T19:40:00Z"}.
# Runs as SYSTEM from a scheduled task (install-cpu-temp.ps1), because Ryzen temperatures are read
# through the PawnIO driver, which answers only administrators. It reads nothing but the CPU's
# temperature sensors, takes no input, opens no network port, and changes no settings.
# Everything it loads comes from its own folder, which only administrators can change.
param([switch]$Once)
$ErrorActionPreference = 'Stop'
$Home_ = 'C:\ProgramData\AgentStudioCpuTemp'
$Out = Join-Path $Home_ 'cpu-temp.json'
Add-Type -Path (Join-Path $Home_ 'lib\LibreHardwareMonitorLib.dll')
$pc = New-Object LibreHardwareMonitor.Hardware.Computer
$pc.IsCpuEnabled = $true
$pc.Open()
try {
  while ($true) {
    $best = $null
    foreach ($hw in $pc.Hardware) {
      $hw.Update()
      foreach ($s in $hw.Sensors) {
        if ($s.SensorType -ne [LibreHardwareMonitor.Hardware.SensorType]::Temperature -or $s.Value -eq $null -or $s.Value -le 0) { continue }
        # Ryzen reports "Core (Tctl/Tdie)" (the control temperature) and per-CCD values; Intel "CPU Package".
        $rank = if ($s.Name -match 'Tctl|Package') { 2 } else { 1 }
        if ($best -eq $null -or $rank -gt $best.rank -or ($rank -eq $best.rank -and $s.Value -gt $best.c)) {
          $best = @{ rank = $rank; c = [math]::Round([double]$s.Value, 1); sensor = $s.Name }
        }
      }
    }
    $at = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    if ($best) { $row = [ordered]@{ c = $best.c; sensor = $best.sensor; at = $at } }
    else { $row = [ordered]@{ c = $null; error = 'no CPU temperature sensor readable'; at = $at } }
    $json = ConvertTo-Json -Compress -InputObject $row
    # Written to a temporary file and moved into place, so a reader never sees half a file.
    $tmp = "$Out.tmp"
    [System.IO.File]::WriteAllText($tmp, $json)
    Move-Item -Force $tmp $Out
    if ($Once) { break }
    Start-Sleep -Seconds 30
  }
} finally { $pc.Close() }
