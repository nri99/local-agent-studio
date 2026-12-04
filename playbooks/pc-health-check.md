# PC health check
Check this Windows PC's general health and report what needs attention. Read-only: change nothing.

Fastest: call the pc_health tool, which runs all of the checks below at once, then do steps 8-9.
Otherwise run each command below exactly as written with run_command (copy it whole; they are tested on
Windows PowerShell 5.1). Each prints its numbers with units and marks problems with
"<- NEEDS ATTENTION", so report those marks as they are instead of recomputing them.

1. Call update_plan with the checks below.
2. Disk space (flags drives under 15% free):
   For what is using space/largest folders, use search_files mode usage with the drive root, depth 1–4 and a 45000 ms budget. Its inventory includes every drive; only the selected root is measured. Keep PARTIAL, unread paths and unexplained bytes in the answer. Cloud volume quotas are not local disk allocation. Never describe a partial profile-folder scan as a whole-drive scan.

   `Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Used -ne $null -and ($_.Used + $_.Free) -gt 0 } | ForEach-Object { $t = $_.Used + $_.Free; $pct = [math]::Round(100 * $_.Free / $t, 1); $flag = if ($pct -lt 15) { ' <- NEEDS ATTENTION (under 15% free)' } else { ' OK' }; '{0}: {1:N0} GB free of {2:N0} GB ({3}% free){4}' -f $_.Name, ($_.Free / 1GB), ($t / 1GB), $pct, $flag }`
3. Memory and CPU (flags memory over 85% used or CPU load over 80%; the report needs both lines):
   `$os = Get-CimInstance Win32_OperatingSystem; $tot = $os.TotalVisibleMemorySize / 1MB; $free = $os.FreePhysicalMemory / 1MB; $used = [math]::Round(100 * (1 - $free / $tot), 1); $cpu = [math]::Round((Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average); $mflag = if ($used -gt 85) { ' <- NEEDS ATTENTION (over 85% used)' } else { ' OK' }; $cflag = if ($cpu -gt 80) { ' <- NEEDS ATTENTION (over 80%)' } else { ' OK' }; 'Memory: {0:N1} GB used of {1:N1} GB ({2}% used){3}' -f ($tot - $free), $tot, $used, $mflag; 'CPU load: {0}%{1}' -f $cpu, $cflag; 'Top processes by memory:'; Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 Name, @{N='MemoryMB'; E={[int]($_.WorkingSet64 / 1MB)}} | Format-Table -AutoSize | Out-String -Width 120; 'Top processes by CPU time:'; Get-Process | Sort-Object CPU -Descending | Select-Object -First 5 Name, @{N='CPUSeconds'; E={[int]$_.CPU}} | Format-Table -AutoSize | Out-String -Width 120`
4. Uptime (flags more than 14 days without a restart):
   `$boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime; $days = [math]::Round(((Get-Date) - $boot).TotalDays, 1); $flag = if ($days -gt 14) { ' <- NEEDS ATTENTION (over 14 days)' } else { ' OK' }; 'Last restart: {0:yyyy-MM-dd HH:mm} ({1} days ago){2}' -f $boot, $days, $flag`
5. Updates and antivirus (flags the newest update older than 45 days, and Defender being off or outdated; no Defender line means another antivirus is in charge):
   `$hf = Get-HotFix | Where-Object InstalledOn | Sort-Object InstalledOn -Descending | Select-Object -First 5; $hf | Format-Table HotFixID, Description, InstalledOn -AutoSize | Out-String -Width 120; $age = [math]::Round(((Get-Date) - $hf[0].InstalledOn).TotalDays); $flag = if ($age -gt 45) { ' <- NEEDS ATTENTION (over 45 days)' } else { ' OK' }; 'Newest update: {0} days ago{1}' -f $age, $flag; Get-MpComputerStatus -ErrorAction SilentlyContinue | ForEach-Object { $sig = [math]::Round(((Get-Date) - $_.AntivirusSignatureLastUpdated).TotalDays, 1); $av = if ($_.AntivirusEnabled) { 'on' } else { 'OFF' }; $rt = if ($_.RealTimeProtectionEnabled) { 'on' } else { 'OFF' }; $dflag = if (-not $_.AntivirusEnabled -or -not $_.RealTimeProtectionEnabled -or $sig -gt 7) { ' <- NEEDS ATTENTION' } else { ' OK' }; 'Defender: antivirus {0}, real-time protection {1}, definitions {2} days old{3}' -f $av, $rt, $sig, $dflag }`
6. Startup programs (list them so the user can decide what's needed):
   `Get-CimInstance Win32_StartupCommand | Select-Object Name, Location, Command | Format-Table -AutoSize -Wrap | Out-String -Width 200`
7. Recent problems (System log errors in the last 7 days, most frequent first):
   `Get-WinEvent -FilterHashtable @{LogName='System'; Level=1,2; StartTime=(Get-Date).AddDays(-7)} -MaxEvents 300 -ErrorAction SilentlyContinue | Group-Object ProviderName, Id | Sort-Object Count -Descending | Select-Object -First 10 Count, @{N='Source, Event ID'; E={$_.Name}}, @{N='Latest message'; E={$l = ($_.Group[0].Message -split '\r?\n')[0]; $l.Substring(0, [math]::Min(140, $l.Length))}} | Format-Table -AutoSize -Wrap | Out-String -Width 220`
8. Write a short report: an overall status line, then each check as OK or Needs attention, with the evidence (the numbers above, with their units) and a suggested fix.
9. Save it to the workspace as pc-health-YYYY-MM-DD.md and give the user the summary and the file path.
