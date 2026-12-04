@echo off
rem Starts Ollama (if needed) and Agent Studio, then opens it in your browser.
cd /d "%~dp0"
curl -s http://127.0.0.1:11434/api/version >nul 2>&1 || (
  echo Starting Ollama...
  start "" /min ollama serve
  timeout /t 4 /nobreak >nul
)
start "" http://localhost:4778
node server\index.js
