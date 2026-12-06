#!/bin/sh
# WireGuard watchdog for the example.org tunnel (runs every minute from wg-watchdog.timer in WSL).
# Seen on 2026-10-09: after WSL restarted, handshakes with the VPS kept succeeding but no data came
# back for six hours (example.org showed 502). If the VPS's tunnel address stops answering, restart
# the tunnel so it reconnects from a fresh socket. At most one restart every 5 minutes.
PEER=10.8.0.1
STAMP=/run/wg-watchdog.last
if ping -c 3 -W 2 "$PEER" >/dev/null 2>&1; then
  exit 0
fi
now=$(date +%s)
last=$(cat "$STAMP" 2>/dev/null || echo 0)
if [ $((now - last)) -lt 300 ]; then
  echo "tunnel to $PEER down; restarted less than 5 minutes ago, waiting"
  exit 0
fi
echo "$now" > "$STAMP"
echo "tunnel to $PEER not answering; restarting wg-quick@wg0"
systemctl restart wg-quick@wg0
sleep 5
if ping -c 3 -W 2 "$PEER" >/dev/null 2>&1; then
  echo "tunnel back up after restart"
else
  echo "tunnel still down after restart (check the VPS side)"
fi
