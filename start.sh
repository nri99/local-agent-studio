#!/usr/bin/env sh
# Starts Ruvo on Linux (or macOS); it opens in your browser once it's listening.
# First time: npm install && npm run setup
cd "$(dirname "$0")" || exit 1
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)" 2>/dev/null || {
  echo "Ruvo needs Node.js 22.19 or newer (found: $(node -v 2>/dev/null || echo none)). Get it from https://nodejs.org"
  exit 1
}
AGENT_STUDIO_OPEN_BROWSER=1 exec node server/index.js
