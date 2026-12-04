# Hidden Windows desktop helper for Agent Studio Coder (sandbox_window mode "native").
# Creates an isolated Win32 desktop via CreateDesktopW so launched GUI/game windows never appear on
# the user's screen or steal focus/cursor. Reads one JSON command per line on stdin and replies on stdout.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class SandboxNative {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct STARTUPINFO {
    public int cb;
    public string lpReserved;
    public string lpDesktop;
    public string lpTitle;
    public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
    public short wShowWindow, cbReserved2;
    public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct PROCESS_INFORMATION {
    public IntPtr hProcess, hThread;
    public int dwProcessId, dwThreadId;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct SECURITY_ATTRIBUTES {
    public int nLength;
    public IntPtr lpSecurityDescriptor;
    public int bInheritHandle;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left, Top, Right, Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
    public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass, SchedulingClass;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct IO_COUNTERS {
    public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
    public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
    public IO_COUNTERS IoInfo;
    public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
  }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr CreateDesktopW(string lpszDesktop, IntPtr lpszDevice, IntPtr pDevmode, int dwFlags, uint dwDesiredAccess, IntPtr lpsa);

  public static IntPtr CreateHiddenDesktop(string name) {
    IntPtr h = CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, 0x000F01FFu, IntPtr.Zero);
    if (h == IntPtr.Zero) throw new Exception("CreateDesktopW failed (Win32 error " + Marshal.GetLastWin32Error() + ")");
    return h;
  }

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool CloseDesktop(IntPtr hDesktop);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool EnumDesktopWindows(IntPtr hDesktop, EnumWindowsProc lpfn, IntPtr lParam);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CreateProcessW(
    string lpApplicationName, string lpCommandLine, IntPtr lpProcessAttributes, IntPtr lpThreadAttributes,
    bool bInheritHandles, uint dwCreationFlags, IntPtr lpEnvironment, string lpCurrentDirectory,
    ref STARTUPINFO lpStartupInfo, out PROCESS_INFORMATION lpProcessInformation);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr CreateFileW(string lpFileName, uint dwDesiredAccess, uint dwShareMode,
    ref SECURITY_ATTRIBUTES lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr hObject);

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool SetInformationJobObject(IntPtr hJob, int JobObjectInfoClass, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION lpJobObjectInfo, int cbJobObjectInfoLength);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern uint ResumeThread(IntPtr hThread);

  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int maxCount);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder sb, int maxCount);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint MapVirtualKeyW(uint uCode, uint uMapType);
  [DllImport("user32.dll")] public static extern short VkKeyScanW(char ch);

  public static IntPtr OpenAppendLog(string path) {
    var sa = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), bInheritHandle = 1 };
    return CreateFileW(path, 0x40000000u, 3u, ref sa, 2u, 0x80u, IntPtr.Zero); // GENERIC_WRITE, CREATE_ALWAYS
  }

  public static long[] LaunchOnDesktop(string desktopName, string cmdLine, string cwd, string stdoutPath, string stderrPath) {
    IntPtr hJob = CreateJobObjectW(IntPtr.Zero, null);
    if (hJob != IntPtr.Zero) {
      var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
      info.BasicLimitInformation.LimitFlags = 0x2000u; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
      if (!SetInformationJobObject(hJob, 9, ref info, Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION)))) {
        CloseHandle(hJob);
        hJob = IntPtr.Zero;
      }
    }
    IntPtr hOut = OpenAppendLog(stdoutPath);
    IntPtr hErr = OpenAppendLog(stderrPath);
    var si = new STARTUPINFO();
    si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
    si.lpDesktop = "WinSta0\\" + desktopName;
    si.dwFlags = 0x00000101; // STARTF_USESHOWWINDOW | STARTF_USESTDHANDLES
    si.wShowWindow = 1; // SW_SHOWNORMAL (inside the hidden desktop!)
    si.hStdInput = new IntPtr(-1);
    si.hStdOutput = hOut;
    si.hStdError = hErr;
    PROCESS_INFORMATION pi;
    bool ok = CreateProcessW(null, cmdLine, IntPtr.Zero, IntPtr.Zero, true, 0x08000004u, IntPtr.Zero, cwd, ref si, out pi); // CREATE_NO_WINDOW | CREATE_SUSPENDED
    int err = Marshal.GetLastWin32Error();
    if (hOut != new IntPtr(-1)) CloseHandle(hOut);
    if (hErr != new IntPtr(-1)) CloseHandle(hErr);
    if (!ok) {
      if (hJob != IntPtr.Zero) CloseHandle(hJob);
      throw new Exception("CreateProcessW failed (Win32 error " + err + ") for: " + cmdLine);
    }
    if (hJob != IntPtr.Zero) AssignProcessToJobObject(hJob, pi.hProcess);
    ResumeThread(pi.hThread);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return new long[] { pi.dwProcessId, hJob.ToInt64() };
  }

  public static List<long> FindWindows(IntPtr hDesktop, HashSet<int> pids) {
    var result = new List<long>();
    var fallback = new List<long>();
    EnumDesktopWindows(hDesktop, (hWnd, lp) => {
      if (!IsWindowVisible(hWnd)) return true;
      RECT rc;
      if (!GetWindowRect(hWnd, out rc)) return true;
      if (rc.Right - rc.Left < 40 || rc.Bottom - rc.Top < 40) return true;
      var cls = new StringBuilder(128);
      GetClassNameW(hWnd, cls, cls.Capacity);
      string clsName = cls.ToString();
      if (clsName == "IME" || clsName == "MSCTFIME UI" || clsName == "Default IME") return true;
      int pid;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pids.Contains(pid)) result.Add(hWnd.ToInt64());
      else fallback.Add(hWnd.ToInt64());
      return true;
    }, IntPtr.Zero);
    return result.Count > 0 ? result : fallback;
  }

  public static string WindowTitle(long hwndVal) {
    var sb = new StringBuilder(512);
    GetWindowTextW(new IntPtr(hwndVal), sb, sb.Capacity);
    return sb.ToString();
  }

  public static int[] WindowRect(long hwndVal) {
    RECT rc;
    if (!GetWindowRect(new IntPtr(hwndVal), out rc)) return new[] { 0, 0, 0, 0 };
    return new[] { rc.Left, rc.Top, rc.Right - rc.Left, rc.Bottom - rc.Top };
  }

  public static byte[] CaptureWindowJpeg(long hwndVal, string savePath) {
    IntPtr hwnd = new IntPtr(hwndVal);
    if (!IsWindow(hwnd)) throw new Exception("Window no longer exists.");
    RECT rc;
    if (!GetWindowRect(hwnd, out rc)) throw new Exception("Could not get window bounds.");
    int w = Math.Max(1, rc.Right - rc.Left);
    int h = Math.Max(1, rc.Bottom - rc.Top);
    using (var bmp = new System.Drawing.Bitmap(w, h)) {
      using (var g = System.Drawing.Graphics.FromImage(bmp)) {
        IntPtr hdc = g.GetHdc();
        bool ok = PrintWindow(hwnd, hdc, 2); // PW_RENDERFULLCONTENT
        if (!ok) PrintWindow(hwnd, hdc, 0);
        g.ReleaseHdc(hdc);
      }
      double scale = Math.Min(1.0, 1280.0 / w);
      int tw = Math.Max(1, (int)(w * scale));
      int th = Math.Max(1, (int)(h * scale));
      using (var scaled = new System.Drawing.Bitmap(tw, th)) {
        using (var g2 = System.Drawing.Graphics.FromImage(scaled)) {
          g2.DrawImage(bmp, 0, 0, tw, th);
        }
        if (!string.IsNullOrEmpty(savePath)) {
          var dir = System.IO.Path.GetDirectoryName(savePath);
          if (!string.IsNullOrEmpty(dir)) System.IO.Directory.CreateDirectory(dir);
          scaled.Save(savePath, System.Drawing.Imaging.ImageFormat.Png);
        }
        using (var ms = new System.IO.MemoryStream()) {
          scaled.Save(ms, System.Drawing.Imaging.ImageFormat.Jpeg);
          return ms.ToArray();
        }
      }
    }
  }

  public static uint KeyToVk(string name) {
    if (string.IsNullOrEmpty(name)) return 0;
    switch (name.ToLowerInvariant()) {
      case "arrowup": case "up": return 0x26;
      case "arrowdown": case "down": return 0x28;
      case "arrowleft": case "left": return 0x25;
      case "arrowright": case "right": return 0x27;
      case "space": case " ": return 0x20;
      case "enter": case "return": return 0x0D;
      case "escape": case "esc": return 0x1B;
      case "tab": return 0x09;
      case "shift": return 0x10;
      case "control": case "ctrl": return 0x11;
      case "backspace": return 0x08;
      case "delete": case "del": return 0x2E;
      default:
        if (name.Length == 1) {
          short v = VkKeyScanW(name[0]);
          if (v != -1) return (uint)(v & 0xFF);
        }
        return 0;
    }
  }

  public static void SendKeysHold(long hwndVal, string[] keys, int holdMs) {
    IntPtr hwnd = new IntPtr(hwndVal);
    var vks = new List<uint>();
    foreach (var k in keys) {
      uint vk = KeyToVk(k);
      if (vk == 0) continue;
      vks.Add(vk);
      uint scan = MapVirtualKeyW(vk, 0);
      IntPtr lDown = new IntPtr((long)((scan << 16) | 1));
      PostMessageW(hwnd, 0x0100, new IntPtr(vk), lDown);
      if (k.Length == 1) PostMessageW(hwnd, 0x0102, new IntPtr((int)k[0]), lDown);
    }
    Thread.Sleep(Math.Max(0, Math.Min(5000, holdMs)));
    foreach (var vk in vks) {
      uint scan = MapVirtualKeyW(vk, 0);
      long lUpVal = unchecked((long)(0xC0000001u | (scan << 16)));
      PostMessageW(hwnd, 0x0101, new IntPtr(vk), new IntPtr(lUpVal));
    }
  }

  public static void SendClick(long hwndVal, int x, int y, string button) {
    IntPtr hwnd = new IntPtr(hwndVal);
    IntPtr lp = new IntPtr(((y & 0xFFFF) << 16) | (x & 0xFFFF));
    bool right = string.Equals(button, "right", StringComparison.OrdinalIgnoreCase);
    PostMessageW(hwnd, 0x0200, IntPtr.Zero, lp); // WM_MOUSEMOVE
    PostMessageW(hwnd, right ? 0x0204u : 0x0201u, new IntPtr(right ? 2 : 1), lp);
    Thread.Sleep(40);
    PostMessageW(hwnd, right ? 0x0205u : 0x0202u, IntPtr.Zero, lp);
  }
}
"@

$script:seq = 0
$script:hDesktop = [IntPtr]::Zero
$script:desktopName = ''
$script:childPid = 0
$script:hJob = [IntPtr]::Zero
$script:hwnd = [long]0
$script:outLog = ''
$script:errLog = ''

function Descendant-Pids([int]$rootPid) {
  $set = New-Object 'System.Collections.Generic.HashSet[int]'
  if ($rootPid -le 0) { return $set }
  [void]$set.Add($rootPid)
  try {
    $procs = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId -ErrorAction SilentlyContinue
    $changed = $true
    while ($changed) {
      $changed = $false
      foreach ($p in $procs) {
        if ($set.Contains([int]$p.ParentProcessId) -and -not $set.Contains([int]$p.ProcessId)) {
          [void]$set.Add([int]$p.ProcessId)
          $changed = $true
        }
      }
    }
  } catch { }
  return $set
}

function Quote-Arg([string]$s) {
  if ($null -eq $s -or $s -eq '') { return '""' }
  if ($s -notmatch '[\s"]') { return $s }
  return '"' + ($s -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
}

function Ensure-Desktop() {
  if ($script:hDesktop -ne [IntPtr]::Zero) { return }
  $script:seq++
  $script:desktopName = "AgentStudioSandbox_${PID}_$($script:seq)"
  $script:hDesktop = [SandboxNative]::CreateHiddenDesktop($script:desktopName)
}

function Cmd-Close() {
  if ($script:hJob -ne [IntPtr]::Zero) {
    [void][SandboxNative]::CloseHandle($script:hJob)
    $script:hJob = [IntPtr]::Zero
  }
  if ($script:childPid -gt 0) {
    try { & taskkill.exe /T /F /PID $script:childPid 2>$null | Out-Null } catch { }
    $script:childPid = 0
  }
  $script:hwnd = 0
  if ($script:hDesktop -ne [IntPtr]::Zero) {
    [void][SandboxNative]::CloseDesktop($script:hDesktop)
    $script:hDesktop = [IntPtr]::Zero
    $script:desktopName = ''
  }
  foreach ($f in @($script:outLog, $script:errLog)) {
    if ($f -and (Test-Path $f)) { Remove-Item $f -Force -ErrorAction SilentlyContinue }
  }
  $script:outLog = ''; $script:errLog = ''
  return 'Closed native sandbox desktop.'
}

function Cmd-Launch($a) {
  Cmd-Close | Out-Null
  Ensure-Desktop
  $cwd = if ($a.cwd) { [string]$a.cwd } else { (Get-Location).Path }
  $cmd = [string]$a.command
  if (-not $cmd) { throw 'command is required.' }
  $resolved = $cmd
  if (-not (Test-Path $resolved)) {
    $gc = Get-Command $cmd -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($gc) { $resolved = $gc.Source }
  }
  $argList = @()
  if ($a.args) { foreach ($x in $a.args) { $argList += (Quote-Arg ([string]$x)) } }
  $cmdLine = (Quote-Arg $resolved) + $(if ($argList.Count) { ' ' + ($argList -join ' ') } else { '' })

  $tmp = [System.IO.Path]::GetTempPath()
  $tag = "as-sbx-${PID}-$($script:seq)"
  $script:outLog = Join-Path $tmp "$tag.out.log"
  $script:errLog = Join-Path $tmp "$tag.err.log"

  $launched = [SandboxNative]::LaunchOnDesktop($script:desktopName, $cmdLine, $cwd, $script:outLog, $script:errLog)
  $script:childPid = [int]$launched[0]
  if ($launched[1] -ne 0) { $script:hJob = [IntPtr]$launched[1] }
  $waitMs = if ($a.waitMs) { [int]$a.waitMs } else { 6000 }
  $deadline = [DateTime]::UtcNow.AddMilliseconds($waitMs)
  while ([DateTime]::UtcNow -lt $deadline) {
    $pids = Descendant-Pids $script:childPid
    $wins = [SandboxNative]::FindWindows($script:hDesktop, $pids)
    if ($wins.Count -gt 0) {
      $script:hwnd = $wins[0]
      $rc = [SandboxNative]::WindowRect($script:hwnd)
      return @{
        pid = $script:childPid
        hwnd = $script:hwnd
        title = [SandboxNative]::WindowTitle($script:hwnd)
        width = $rc[2]
        height = $rc[3]
      }
    }
    Start-Sleep -Milliseconds 150
  }
  $errTail = if (Test-Path $script:errLog) { (Get-Content $script:errLog -Raw -ErrorAction SilentlyContinue) } else { '' }
  throw "No window appeared within ${waitMs}ms on hidden desktop.${errTail}"
}

function Cmd-Look($a) {
  if ($script:hwnd -eq 0) { throw 'No active native window. Call open first.' }
  $outPath = if ($a.outPath) { [string]$a.outPath } else { '' }
  $bytes = [SandboxNative]::CaptureWindowJpeg($script:hwnd, $outPath)
  $rc = [SandboxNative]::WindowRect($script:hwnd)
  return @{
    image = [Convert]::ToBase64String($bytes)
    title = [SandboxNative]::WindowTitle($script:hwnd)
    width = $rc[2]
    height = $rc[3]
  }
}

function Cmd-Input($a) {
  if ($script:hwnd -eq 0) { throw 'No active native window. Call open first.' }
  $did = @()
  if ($a.keys -and $a.keys.Count -gt 0) {
    $hold = if ($null -ne $a.holdMs) { [int]$a.holdMs } else { 80 }
    [string[]]$kArr = @($a.keys | ForEach-Object { [string]$_ })
    [SandboxNative]::SendKeysHold($script:hwnd, $kArr, $hold)
    $did += "keys [$($kArr -join ', ')] (${hold}ms)"
  }
  if ($a.click) {
    $btn = if ($a.click.button) { [string]$a.click.button } else { 'left' }
    [SandboxNative]::SendClick($script:hwnd, [int]$a.click.x, [int]$a.click.y, $btn)
    $did += "click ($($a.click.x), $($a.click.y), $btn)"
  }
  return "Sent $($did -join ' and ') to hidden window."
}

function Cmd-Logs() {
  $out = if ($script:outLog -and (Test-Path $script:outLog)) { Get-Content $script:outLog -Raw -ErrorAction SilentlyContinue } else { '' }
  $err = if ($script:errLog -and (Test-Path $script:errLog)) { Get-Content $script:errLog -Raw -ErrorAction SilentlyContinue } else { '' }
  return @{ stdout = [string]$out; stderr = [string]$err }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $res = @{}
  try {
    $req = $line | ConvertFrom-Json
    $res.id = $req.id
    $a = $req.args
    $res.result = switch ($req.cmd) {
      'launch' { Cmd-Launch $a }
      'look' { Cmd-Look $a }
      'input' { Cmd-Input $a }
      'logs' { Cmd-Logs }
      'close' { Cmd-Close }
      default { throw "Unknown command $($req.cmd)" }
    }
    $res.ok = $true
  } catch {
    $res.ok = $false
    $res.error = $_.Exception.Message
  }
  [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}
Cmd-Close | Out-Null
