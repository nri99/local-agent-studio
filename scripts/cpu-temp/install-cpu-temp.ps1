# Sets up read-only CPU temperature for Agent Studio (and Claude) without giving them admin rights.
# Run ONCE, yourself, in an administrator PowerShell:
#   powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\you\dev\agent-studio\scripts\cpu-temp\install-cpu-temp.ps1"
# To remove everything it set up:
#   powershell -NoProfile -ExecutionPolicy Bypass -File "...\install-cpu-temp.ps1" -Uninstall
#
# What it does:
#  1. Creates C:\ProgramData\AgentStudioCpuTemp, which only SYSTEM and Administrators can change
#     (your normal account, Agent Studio and Claude can only read it).
#  2. Copies cpu-temp-writer.ps1 and the LibreHardwareMonitor library into it. The task runs these
#     copies, so nothing a normal account can edit ever runs as admin.
#  3. Registers the scheduled task "AgentStudio CPU temperature": runs the writer as SYSTEM at
#     startup, restarts it if it stops. The writer only reads CPU temperature sensors (through the
#     PawnIO driver already installed) and writes cpu-temp.json there every 30 seconds.
#  It installs no driver, opens no network port and changes no other setting.
param([switch]$Uninstall, [string]$Lhm = '')
$ErrorActionPreference = 'Stop'
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this from an administrator PowerShell (right-click PowerShell > Run as administrator).'
}
$Name = 'AgentStudio CPU temperature'
$Home_ = 'C:\ProgramData\AgentStudioCpuTemp'

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $Home_ -ErrorAction SilentlyContinue
  'Removed the task and C:\ProgramData\AgentStudioCpuTemp.'
  return
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
# The library sits next to the agent-studio folder (...\dev\tools\LibreHardwareMonitor\app), found
# from this script's own location: the admin account running this (e.g. SafeAdmin) isn't the one
# whose dev folder it is. -Lhm gives the folder explicitly.
if (-not $Lhm) { $Lhm = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $here))) 'tools\LibreHardwareMonitor\app' }
$lhm = $Lhm
if (-not (Test-Path (Join-Path $lhm 'LibreHardwareMonitorLib.dll'))) { throw "LibreHardwareMonitorLib.dll not found in $lhm" }
if (-not (Get-Service -Name PawnIO -ErrorAction SilentlyContinue)) { throw 'The PawnIO driver is not installed (LibreHardwareMonitor needs it for Ryzen temperatures).' }

# 1. The folder: SYSTEM and Administrators full control, everyone else read only, nothing inherited.
New-Item -ItemType Directory -Force (Join-Path $Home_ 'lib') | Out-Null
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
foreach ($who in @('NT AUTHORITY\SYSTEM', 'BUILTIN\Administrators')) {
  $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($who, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
}
$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule('BUILTIN\Users', 'ReadAndExecute', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
Set-Acl -Path $Home_ -AclObject $acl

# 2. The copies that run as SYSTEM (the library and its .dll dependencies, and the writer).
Copy-Item -Force (Join-Path $lhm '*.dll') (Join-Path $Home_ 'lib')
Copy-Item -Force (Join-Path $here 'cpu-temp-writer.ps1') (Join-Path $Home_ 'cpu-temp-writer.ps1')
# The copies inherit the folder's permissions (read-only for normal accounts).

# 3. The task (Windows PowerShell 5.1: the library needs the .NET Framework).
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Home_\cpu-temp-writer.ps1`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Writes only the CPU temperature to C:\ProgramData\AgentStudioCpuTemp\cpu-temp.json every 30 seconds (read-only for normal accounts).' -Force | Out-Null
Start-ScheduledTask -TaskName $Name
Start-Sleep -Seconds 8
$file = Join-Path $Home_ 'cpu-temp.json'
if (Test-Path $file) { "Done. CPU temperature now: $(Get-Content $file -Raw)" } else { 'The task started but has not written cpu-temp.json yet; check again in 30 seconds.' }
