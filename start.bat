@echo off
rem Starts Ruvo (and Ollama, if installed and not running); it opens in your browser once it's listening.
cd /d "%~dp0"
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)" 2>nul || (
  echo Ruvo needs Node.js 22.19 or newer. Get it from https://nodejs.org
  pause
  exit /b 1
)
where ollama >nul 2>&1 && (
  curl -s http://127.0.0.1:11434/api/version >nul 2>&1 || (
    echo Starting Ollama...
    start "" /min ollama serve
    timeout /t 4 /nobreak >nul
  )
)
set AGENT_STUDIO_OPEN_BROWSER=1
node server\index.js
