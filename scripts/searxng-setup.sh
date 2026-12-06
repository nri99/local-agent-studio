#!/bin/sh
# Runs SearXNG (open-source metasearch) in Docker for Agent Studio's web_search: it queries Google,
# Bing, DuckDuckGo, Brave and others at once and copes with any one engine blocking. Bound to
# 127.0.0.1 only; Windows reaches it through WSL's localhost forwarding.
# Run inside WSL: sh /mnt/c/Users/you/dev/agent-studio/scripts/searxng-setup.sh
set -e
DIR="$HOME/searxng"
mkdir -p "$DIR"
if [ ! -f "$DIR/settings.yml" ]; then
  cat > "$DIR/settings.yml" <<YML
use_default_settings: true
server:
  secret_key: "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  limiter: false
  image_proxy: false
search:
  safe_search: 0
  formats:
    - html
    - json
# More engines spread the load: with only DuckDuckGo, Google CSE and Brave, bursts of agent
# searches got all three rate-limited at once (CAPTCHA / too many requests).
engines:
  - name: bing
    disabled: false
  - name: google
    disabled: false
  - name: yahoo
    disabled: false
  - name: qwant
    disabled: false
  - name: brave
    disabled: false
  - name: duckduckgo
    disabled: false
  - name: mojeek
    disabled: false
  - name: wikipedia
    disabled: false
YML
fi
docker rm -f searxng >/dev/null 2>&1 || true
docker run -d --name searxng --restart unless-stopped \
  -p 127.0.0.1:8888:8080 \
  -v "$DIR:/etc/searxng" \
  docker.io/searxng/searxng:latest
