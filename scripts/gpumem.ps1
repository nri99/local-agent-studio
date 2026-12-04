# Video memory by process (Windows performance counters; no driver or tool needed). One line per process
# using 30 MB or more: "<pid> <name> <dedicated MB> <shared MB>". Shared memory is system RAM the GPU reaches
# over PCIe: llama-server's buffers there make the model 2-3x slower (2026-11-06: 1.3 GB spilled while Steam,
# the EA app and browsers held ~1 GB of an 8 GB card, and writing fell from 32 to 13 tokens a second).
$rows = @{}
$samples = Get-Counter '\GPU Process Memory(*)\Shared Usage', '\GPU Process Memory(*)\Dedicated Usage' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty CounterSamples
foreach ($x in $samples) {
  $procId = [regex]::Match($x.InstanceName, 'pid_(\d+)').Groups[1].Value
  if (-not $procId) { continue }
  if (-not $rows.ContainsKey($procId)) { $rows[$procId] = @{ d = 0; s = 0 } }
  if ($x.Path -like '*shared usage') { $rows[$procId].s += $x.CookedValue } else { $rows[$procId].d += $x.CookedValue }
}
foreach ($procId in $rows.Keys) {
  $r = $rows[$procId]
  if (($r.d + $r.s) -lt 30MB) { continue }
  $n = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName
  if (-not $n) { continue }
  '{0} {1} {2:F0} {3:F0}' -f $procId, $n, ($r.d / 1MB), ($r.s / 1MB)
}
