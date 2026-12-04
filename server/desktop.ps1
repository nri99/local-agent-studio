# Desktop helper for Agent Studio: lets agents see and operate Windows apps through UI Automation,
# the accessibility API screen readers use. Every window's controls are listed as text with numbered
# refs (like the browser tools), so it works without vision. Runs as a long-lived process that reads
# one JSON command per line on stdin and answers with one JSON line on stdout.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;
public static class DeskNative {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  // Windows only lets the foreground app hand over focus; a synthetic Alt press lifts that lock.
  public static void Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
  }
  public static void Click(int x, int y, bool right) {
    SetCursorPos(x, y);
    mouse_event(right ? 0x0008u : 0x0002u, 0, 0, 0, UIntPtr.Zero);
    mouse_event(right ? 0x0010u : 0x0004u, 0, 0, 0, UIntPtr.Zero);
  }
  // Invoke blocks until a modal dialog it opens is closed (e.g. Save As), so run it on its own thread.
  public static bool InvokeWithTimeout(AutomationElement e, int ms) {
    var t = new Thread(() => { try { ((InvokePattern)e.GetCurrentPattern(InvokePattern.Pattern)).Invoke(); } catch { } });
    t.IsBackground = true;
    t.Start();
    return t.Join(ms);
  }
}
"@

$AE = [System.Windows.Automation.AutomationElement]
$Scope = [System.Windows.Automation.TreeScope]
$AllCond = [System.Windows.Automation.Condition]::TrueCondition
$script:refs = @{}
$script:window = $null

# Controls worth a ref (things you can click, type into or select); Text becomes plain content.
$Interactive = @('Button', 'Edit', 'CheckBox', 'RadioButton', 'ComboBox', 'ListItem', 'MenuItem', 'TabItem', 'Hyperlink',
  'TreeItem', 'SplitButton', 'Slider', 'Spinner', 'DataItem', 'Document', 'HeaderItem')

function Short([string]$s, [int]$n) {
  $s = ($s -replace '\s+', ' ').Trim()
  if ($s.Length -gt $n) { return $s.Substring(0, $n) + '...' }
  return $s
}

function ProcName($pid_) { try { return (Get-Process -Id $pid_).ProcessName } catch { return '' } }

function TopWindows() {
  $all = $AE::RootElement.FindAll($Scope::Children, $AllCond)
  $list = @()
  foreach ($w in $all) { try { if ($w.Current.Name -and -not $w.Current.IsOffscreen) { $list += $w } } catch { } }
  return $list
}

function Find-Window($spec) {
  $wins = TopWindows
  if ("$spec" -match '^\d+$') { foreach ($w in $wins) { if ($w.Current.NativeWindowHandle -eq [int]$spec) { return $w } } }
  $s = "$spec".ToLower()
  foreach ($w in $wins) { if ($w.Current.Name.ToLower().Contains($s)) { return $w } }
  foreach ($w in $wins) { if ((ProcName $w.Current.ProcessId).ToLower() -eq $s) { return $w } }
  throw "No open window matches '$spec'. Call desktop_windows to list windows, or desktop_launch to start the app."
}

function Get-Ref($ref) {
  $e = $script:refs[[int]$ref]
  if (-not $e) { throw "No element with ref $ref. Call desktop_read to refresh the element list." }
  try { $null = $e.Current.Name } catch { throw "Element $ref no longer exists (the window changed). Call desktop_read again." }
  return $e
}

function Pattern($e, $pattern) {
  $p = $null
  if ($e.TryGetCurrentPattern($pattern, [ref]$p)) { return $p }
  return $null
}

function Focus-Of($e) {
  # Walk up to the top-level window that owns the element and bring it to the front.
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $node = $e
  while ($node) {
    $parent = $walker.GetParent($node)
    if (-not $parent -or $parent -eq $AE::RootElement) { break }
    $node = $parent
  }
  $h = [IntPtr]$node.Current.NativeWindowHandle
  if ($h -ne [IntPtr]::Zero) { [DeskNative]::Focus($h); Start-Sleep -Milliseconds 150 }
}

function Cmd-Windows() {
  $fg = [DeskNative]::GetForegroundWindow()
  $lines = foreach ($w in TopWindows) {
    $h = $w.Current.NativeWindowHandle
    $mark = if ([IntPtr]$h -eq $fg) { ' (active)' } else { '' }
    "- $(Short $w.Current.Name 90)  [process: $(ProcName $w.Current.ProcessId), window: $h]$mark"
  }
  if (-not $lines) { return 'No open windows.' }
  return "Open windows:`n" + ($lines -join "`n")
}

function Cmd-Read($spec, $max) {
  if (-not $max) { $max = 150 }
  $w = if ($spec) { Find-Window $spec } elseif ($script:window) { $script:window } else { throw 'Pass window (a title, process name or window number from desktop_windows).' }
  $script:window = $w
  $script:refs = @{}
  $cond = New-Object System.Windows.Automation.PropertyCondition($AE::IsOffscreenProperty, $false)
  $els = $w.FindAll($Scope::Descendants, $cond)
  $lines = New-Object System.Collections.Generic.List[string]
  $texts = New-Object System.Collections.Generic.List[string]
  $docText = ''
  $n = 0
  $skipped = 0
  # Controls (buttons, fields, menus) come first; repeated items (grid cells, list rows, tree nodes)
  # after them with their own cap, so a big grid can't push the buttons out of the listing.
  $controls = New-Object System.Collections.Generic.List[object]
  $items = New-Object System.Collections.Generic.List[object]
  foreach ($e in $els) {
    try {
      $c = $e.Current
      $type = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
      if ($type -eq 'Text') { $name = Short $c.Name 80; if ($name -and $texts.Count -lt 80 -and -not $texts.Contains($name)) { $texts.Add($name) }; continue }
      if ($type -eq 'Pane') {
        # Older Win32 apps expose buttons as small named panes; clicking them uses the mouse.
        $r = $c.BoundingRectangle
        if ($c.Name -and -not $r.IsEmpty -and $r.Width -lt 500 -and $r.Height -lt 120) { $controls.Add($e) }
        continue
      }
      if ($Interactive -notcontains $type) { continue }
      if ($type -in 'DataItem', 'ListItem', 'TreeItem') { $items.Add($e) } else { $controls.Add($e) }
    } catch { }
  }
  $itemCap = [Math]::Min(60, [Math]::Max(20, $max - $controls.Count))
  $ordered = @($controls | Select-Object -First $max) + @($items | Select-Object -First $itemCap)
  $skipped = [Math]::Max(0, $controls.Count - $max) + [Math]::Max(0, $items.Count - $itemCap)
  foreach ($e in $ordered) {
    try {
      $c = $e.Current
      $type = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
      $name = Short $c.Name 80
      $n++
      $script:refs[$n] = $e
      $extra = ''
      $vp = Pattern $e ([System.Windows.Automation.ValuePattern]::Pattern)
      if ($vp) { $v = $vp.Current.Value; if ($v) { $extra += " value=`"$(Short $v 150)`"" }; if ($vp.Current.IsReadOnly -and $type -eq 'Edit') { $extra += ' (read-only)' } }
      $tg = Pattern $e ([System.Windows.Automation.TogglePattern]::Pattern)
      if ($tg) { $extra += " ($($tg.Current.ToggleState.ToString().ToLower()))" }
      $si = Pattern $e ([System.Windows.Automation.SelectionItemPattern]::Pattern)
      if ($si -and $si.Current.IsSelected) { $extra += ' (selected)' }
      $ec = Pattern $e ([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
      if ($ec -and $type -in 'MenuItem', 'ComboBox', 'TreeItem', 'SplitButton') { $extra += " ($($ec.Current.ExpandCollapseState.ToString().ToLower()))" }
      if (-not $c.IsEnabled) { $extra += ' (disabled)' }
      if ($type -eq 'Document' -and -not $docText) {
        $tp = Pattern $e ([System.Windows.Automation.TextPattern]::Pattern)
        if ($tp) { $docText = $tp.DocumentRange.GetText(6000) }
      }
      $lines.Add("[$n] $type `"$name`"$extra")
    } catch { }
  }
  $title = $w.Current.Name
  $out = "Window: $title  [process: $(ProcName $w.Current.ProcessId), window: $($w.Current.NativeWindowHandle)]`n"
  $out += "Elements (use the [number] with desktop_click / desktop_type):`n" + ($lines -join "`n")
  if ($skipped) { $out += "`n... $skipped more elements not listed (pass a larger max, or work through menus/dialogs step by step)" }
  if ($texts.Count) { $out += "`n`nText on screen:`n" + ($texts -join ' | ') }
  if ($docText) { $out += "`n`nDocument content:`n$docText" }
  return $out
}

function Cmd-Describe($ref) {
  $e = Get-Ref $ref
  $c = $e.Current
  return "$($c.ControlType.ProgrammaticName -replace '^ControlType\.', '') `"$(Short $c.Name 80)`""
}

function Cmd-Click($ref, $right) {
  $e = Get-Ref $ref
  $how = ''
  if (-not $right) {
    if (Pattern $e ([System.Windows.Automation.InvokePattern]::Pattern)) {
      $done = [DeskNative]::InvokeWithTimeout($e, 3000)
      $how = if ($done) { 'invoked' } else { 'invoked (it opened something that is still waiting, likely a dialog)' }
    } elseif ($p = Pattern $e ([System.Windows.Automation.TogglePattern]::Pattern)) { $p.Toggle(); $how = 'toggled' }
    elseif ($p = Pattern $e ([System.Windows.Automation.SelectionItemPattern]::Pattern)) { $p.Select(); $how = 'selected' }
    elseif ($p = Pattern $e ([System.Windows.Automation.ExpandCollapsePattern]::Pattern)) {
      if ($p.Current.ExpandCollapseState -eq 'Collapsed') { $p.Expand(); $how = 'expanded' } else { $p.Collapse(); $how = 'collapsed' }
    }
  }
  if (-not $how) {
    # No accessible action: click its center with the mouse.
    Assert-Unlocked
    Focus-Of $e
    $r = $e.Current.BoundingRectangle
    if ($r.IsEmpty) { throw "Element $ref has no position on screen; it may be hidden. Call desktop_read again." }
    [DeskNative]::Click([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2), [bool]$right)
    $how = if ($right) { 'right-clicked with the mouse' } else { 'clicked with the mouse' }
  }
  Start-Sleep -Milliseconds 600
  return "Element $ref $how."
}

# Keystrokes, mouse clicks, focus changes and screenshots need an unlocked screen; reading controls and
# setting values through UI Automation work either way.
function Assert-Unlocked() {
  if (Get-Process LogonUI -ErrorAction SilentlyContinue) {
    throw 'The PC is locked, so Windows blocks keystrokes, mouse clicks and window focus (and modern apps like Settings show no content). Reading controls and setting field values still work. Ask the user to unlock the screen, or do the job another way (commands, files).'
  }
}

function Escape-Keys([string]$s) { return ($s -replace '([+^%~(){}\[\]])', '{$1}') -replace "`r?`n", '{ENTER}' }

function Cmd-Type($ref, [string]$text, $submit) {
  $e = Get-Ref $ref
  $how = ''
  $vp = Pattern $e ([System.Windows.Automation.ValuePattern]::Pattern)
  if ($vp -and -not $vp.Current.IsReadOnly -and $text -notmatch "`n") {
    try { $vp.SetValue($text); $how = 'set' } catch { $how = '' }
  }
  if (-not $how) {
    Assert-Unlocked
    Focus-Of $e
    try { $e.SetFocus() } catch { }
    [System.Windows.Forms.SendKeys]::SendWait('^a')
    [System.Windows.Forms.SendKeys]::SendWait((Escape-Keys $text))
    $how = 'typed'
  }
  if ($submit) {
    Assert-Unlocked
    Focus-Of $e
    try { $e.SetFocus() } catch { }
    [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  }
  Start-Sleep -Milliseconds 400
  return "Text $how into element $ref$(if ($submit) { ' and pressed Enter' })."
}

function Cmd-Keys($spec, [string]$keys) {
  Assert-Unlocked
  if ($spec) { $w = Find-Window $spec; $script:window = $w; [DeskNative]::Focus([IntPtr]$w.Current.NativeWindowHandle); Start-Sleep -Milliseconds 200 }
  [System.Windows.Forms.SendKeys]::SendWait($keys)
  Start-Sleep -Milliseconds 500
  $fg = [DeskNative]::GetForegroundWindow()
  $active = ''
  foreach ($w in TopWindows) { if ([IntPtr]$w.Current.NativeWindowHandle -eq $fg) { $active = $w.Current.Name } }
  return "Sent keys $keys. Active window: $active"
}

function Cmd-Launch([string]$app) {
  $before = @{}
  foreach ($w in TopWindows) { $before[$w.Current.NativeWindowHandle] = 1 }
  # Resolve bare names ("notepad", "excel") to programs first: Start-Process treats them as files in
  # the current folder otherwise, which opens a "Pick an app" dialog.
  $cmd = Get-Command $app -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  $appPaths = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$app$(if ($app -notmatch '\.exe$') { '.exe' })"
  if ($cmd) { Start-Process -FilePath $cmd.Source -WorkingDirectory $env:USERPROFILE | Out-Null }
  elseif (Test-Path $appPaths) { Start-Process -FilePath (Get-ItemProperty $appPaths).'(default)' -WorkingDirectory $env:USERPROFILE | Out-Null }
  else { Start-Process $app -WorkingDirectory $env:USERPROFILE | Out-Null }
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 500
    $new = @(TopWindows | Where-Object { -not $before.ContainsKey($_.Current.NativeWindowHandle) })
    if ($new.Count) {
      $script:window = $new[0]
      return "Started $app. New window: $($new[0].Current.Name)  [window: $($new[0].Current.NativeWindowHandle)]. Call desktop_read to see its controls."
    }
  }
  return "Started $app, but no new window appeared within 10 seconds (it may reuse an existing window or run in the background). Call desktop_windows."
}

function Cmd-Look($spec) {
  Assert-Unlocked
  $w = if ($spec) { Find-Window $spec } elseif ($script:window) { $script:window } else { $null }
  $bounds = if ($w) { $w.Current.BoundingRectangle } else { [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
  if ($w) { [DeskNative]::Focus([IntPtr]$w.Current.NativeWindowHandle); Start-Sleep -Milliseconds 300 }
  $bw = [Math]::Max(1, [int]$bounds.Width); $bh = [Math]::Max(1, [int]$bounds.Height)
  $bmp = New-Object System.Drawing.Bitmap $bw, $bh
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen([int]$bounds.X, [int]$bounds.Y, 0, 0, $bmp.Size)
  $scale = [Math]::Min(1.0, 1280.0 / $bw)
  $out = New-Object System.Drawing.Bitmap ([int]($bw * $scale)), ([int]($bh * $scale))
  $g2 = [System.Drawing.Graphics]::FromImage($out)
  $g2.DrawImage($bmp, 0, 0, $out.Width, $out.Height)
  $ms = New-Object System.IO.MemoryStream
  $out.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $g.Dispose(); $g2.Dispose(); $bmp.Dispose(); $out.Dispose()
  return [Convert]::ToBase64String($ms.ToArray())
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
      'windows' { Cmd-Windows }
      'read' { Cmd-Read $a.window $a.max }
      'describe' { Cmd-Describe $a.ref }
      'click' { Cmd-Click $a.ref $a.right }
      'type' { Cmd-Type $a.ref $a.text $a.submit }
      'keys' { Cmd-Keys $a.window $a.keys }
      'launch' { Cmd-Launch $a.app }
      'look' { Cmd-Look $a.window }
      default { throw "Unknown command $($req.cmd)" }
    }
    $res.ok = $true
  } catch {
    $res.ok = $false
    $res.error = $_.Exception.Message
  }
  [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
}
