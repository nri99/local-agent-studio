# Prints the GPU's temperature sensors as JSON: [{"gpu":"...","sensor":"GPU Hot Spot","c":71}, ...].
# Reads only (no settings are changed), through LibreHardwareMonitorLib.dll from the official
# LibreHardwareMonitor release. Runs in Windows PowerShell 5.1 (.NET Framework), which the DLL needs.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\gputemp.ps1 [-Dll <path>]
param([string]$Dll = "$env:USERPROFILE\dev\tools\LibreHardwareMonitor\app\LibreHardwareMonitorLib.dll", [switch]$Cpu)
$ErrorActionPreference = 'Stop'
Add-Type -Path $Dll
$pc = New-Object LibreHardwareMonitor.Hardware.Computer
$pc.IsGpuEnabled = $true
if ($Cpu) { $pc.IsCpuEnabled = $true; $pc.IsMotherboardEnabled = $true }
$pc.Open()
try {
  $out = @()
  foreach ($hw in $pc.Hardware) {
    $hw.Update()
    foreach ($s in $hw.Sensors) {
      # 0 means unreadable (Ryzen CPU temperatures need a kernel driver this script doesn't install).
      if ($s.SensorType -eq [LibreHardwareMonitor.Hardware.SensorType]::Temperature -and $s.Value -ne $null -and $s.Value -gt 0) {
        $out += [pscustomobject]@{ gpu = $hw.Name; sensor = $s.Name; c = [math]::Round([double]$s.Value, 1) }
      }
    }
  }
  ConvertTo-Json -InputObject @($out) -Compress
} finally { $pc.Close() }
