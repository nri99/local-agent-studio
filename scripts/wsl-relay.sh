#!/bin/sh
# Runs scripts/wsl-relay.js (next to this file) with Windows Node (see that file). Used by agent-studio-forward.service.
DIR=$(cd "$(dirname "$0")" && pwd)
exec "/mnt/c/Program Files/nodejs/node.exe" "$(wslpath -w "$DIR/wsl-relay.js")" "${1:-4778}"
