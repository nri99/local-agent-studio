// CPU and GPU temperatures for pc_health. Read-only, no admin needed:
//   - CPU: C:\ProgramData\AgentStudioCpuTemp\cpu-temp.json, written every minute by the SYSTEM task
//     "AgentStudio CPU temperature" (scripts/cpu-temp; the user installed it once as admin). Ryzen
//     temperatures need a kernel driver, which only that task has.
//   - GPU: scripts/gputemp.ps1 through LibreHardwareMonitorLib.dll (GPU sensors need no driver).
// Replaces checking these by hand from the side scripts (2026-10-24: "one unified tool").
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CPU_FILE = 'C:\\ProgramData\\AgentStudioCpuTemp\\cpu-temp.json';

export function cpuTemp(file = CPU_FILE) { // file: tests pass their own
  try {
    const t = JSON.parse(fs.readFileSync(file, 'utf8'));
    const age = (Date.now() - new Date(t.at).getTime()) / 60000;
    return { c: Number(t.c), sensor: t.sensor, stale: !(age < 10) };
  } catch { return null; }
}

export function gpuTemps() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'gputemp.ps1')], { windowsHide: true, timeout: 30000 }, (err, out) => {
      if (err) return resolve(null);
      try { const j = JSON.parse(String(out).trim() || '[]'); resolve(Array.isArray(j) ? j : [j]); } catch { resolve(null); }
    });
  });
}

// The "## Temperatures" section of the health report. Limits: CPU 90 °C (Ryzen Tctl), GPU core 85 °C,
// GPU hot spot 100 °C.
export function temperatureReport(cpu, gpu) {
  const lines = [];
  if (cpu) lines.push(`CPU (${cpu.sensor}): ${cpu.c} °C${cpu.stale ? ' (reading is over 10 minutes old: the CPU temperature task may have stopped)' : ''}${cpu.c >= 90 ? ' <- NEEDS ATTENTION (90 °C or more)' : ' OK'}`);
  else lines.push('CPU: not available (the "AgentStudio CPU temperature" task is not installed or not running)');
  for (const s of gpu || []) {
    const limit = /hot ?spot|junction/i.test(s.sensor) ? 100 : 85;
    lines.push(`GPU ${s.gpu} ${s.sensor}: ${s.c} °C${s.c >= limit ? ` <- NEEDS ATTENTION (${limit} °C or more)` : ' OK'}`);
  }
  if (!gpu) lines.push('GPU: not available (LibreHardwareMonitor not found)');
  return `## Temperatures\n${lines.join('\n')}`;
}
