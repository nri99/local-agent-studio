# One-line install of Ruvo on Windows, in PowerShell:
#   irm https://raw.githubusercontent.com/nri99/ruvo/main/scripts/install.ps1 | iex
# Gets the code into %USERPROFILE%\ruvo (or $env:RUVO_DIR), installs it, downloads the browser, the llama.cpp engine
# and a model, then starts Ruvo. Running it again updates an existing install. Git and Node.js, if missing, are
# installed with winget after you say yes.
# $env:RUVO_REPO installs from another clone (testing). Unattended: $env:RUVO_MODEL = '8b'|'small'|'none' picks the model without asking, $env:RUVO_NO_START = '1' skips starting.
# Everything runs in its own scope, so `irm | iex` leaves the user's PowerShell settings as they were.
& {
$ErrorActionPreference = 'Stop'

$Dir = if ($env:RUVO_DIR) { $env:RUVO_DIR } else { Join-Path $HOME 'ruvo' }
$Repo = if ($env:RUVO_REPO) { $env:RUVO_REPO } else { 'https://github.com/nri99/ruvo.git' }
function Say($t) { Write-Host "`n$t" -ForegroundColor Cyan }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Test-NodeOk {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { return $false }
  node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)" 2>$null
  return $LASTEXITCODE -eq 0
}
function Install-WithWinget($id, $name) {
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
    throw "$name is missing and winget isn't available. Install $name yourself, then run this installer again."
  }
  $a = Read-Host "$name is missing. Install it with winget now? [Y/n]"
  if ($a -match '^[nN]') { throw "Install $name, then run this installer again." }
  winget install --id $id -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
}

Say "Installing Ruvo into $Dir"
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Install-WithWinget 'Git.Git' 'Git' }
if (-not (Test-NodeOk)) { Install-WithWinget 'OpenJS.NodeJS.LTS' 'Node.js 22.19 or newer' }
if (-not (Test-NodeOk)) { throw 'Node.js 22.19 or newer is still not found. Open a new PowerShell window and run this installer again.' }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { Write-Host "Note: Python isn't installed. Ruvo works without it, but agents can't run Python tasks until you add it." }

if (Test-Path (Join-Path $Dir '.git')) {
  Say 'Updating the existing install'
  git -C $Dir pull --ff-only
} else {
  git clone --depth 1 $Repo $Dir
}
if ($LASTEXITCODE) { throw 'Getting the code failed (see above).' }
Set-Location $Dir

Say 'Installing packages'
npm ci --no-audit --no-fund
if ($LASTEXITCODE) { throw 'npm ci failed (see above).' }

Write-Host "`nRuvo runs a local AI model. Which one should it download?"
Write-Host '  1) Qwen3 8B, 5 GB: for a graphics card with 8 GB or more (recommended)'
Write-Host '  2) Qwen3 1.7B, 2 GB: no graphics card or a smaller one (runs on the CPU)'
Write-Host "  n) None for now (put your own .gguf file in $Dir\models later)"
$choice = if ($env:RUVO_MODEL) { $env:RUVO_MODEL } else { Read-Host 'Choice [1]' }
$model = switch -Regex ("$choice".Trim()) { '^(|1|8b)$' { '8b' } '^(2|small)$' { 'small' } default { 'none' } }

Say 'Downloading the browser, the engine and the model (a few minutes)'
# The two steps of `npm run setup`, called directly: PowerShell can drop the `--` that passes --model through npm.
npx playwright install chromium
if ($LASTEXITCODE) { throw 'Downloading the browser failed (see above). Run this installer again to retry.' }
node scripts/setup-engine.mjs --model $model
if ($LASTEXITCODE) { throw 'Setup failed (see above). Run this installer again to retry.' }

Say "Done. Ruvo is in $Dir"
Write-Host "Start it any time by double-clicking $Dir\start.bat"
Write-Host "On first start, sign in with the password in $Dir\data\initial-password.txt"
if ($env:RUVO_NO_START) { return }
$a = Read-Host 'Start Ruvo now? [Y/n]'
if ($a -notmatch '^[nN]') { Start-Process -FilePath (Join-Path $Dir 'start.bat') -WorkingDirectory $Dir }
}
