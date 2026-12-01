#!/bin/bash
# Installs the Cars Finder collector as a macOS LaunchAgent (starts at login,
# restarts on crash). Run from anywhere:  bash apps/collector/deploy/macos/install-launchd.sh
# Uninstall:  bash apps/collector/deploy/macos/install-launchd.sh --uninstall
set -euo pipefail

LABEL="ua.carsfinder.collector"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
COLLECTOR_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOMAIN="gui/$(id -u)"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed $LABEL"
  exit 0
fi

NODE="$(command -v node || true)"
if [[ -z "$NODE" ]]; then
  echo "node not found in PATH. Install Node.js 20+ first (brew install node)." >&2
  exit 1
fi
if [[ ! -f "$COLLECTOR_DIR/.env" ]]; then
  echo "Missing $COLLECTOR_DIR/.env (run pnpm setup:cloudflare first)." >&2
  exit 1
fi
mkdir -p "$COLLECTOR_DIR/logs" "$HOME/Library/LaunchAgents"

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>--import</string>
    <string>tsx</string>
    <string>src/main.ts</string>
  </array>
  <key>WorkingDirectory</key><string>$COLLECTOR_DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(dirname "$NODE"):/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$COLLECTOR_DIR/logs/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$COLLECTOR_DIR/logs/launchd.err.log</string>
</dict>
</plist>
PLIST

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST"
launchctl enable "$DOMAIN/$LABEL"
echo "Installed and started $LABEL"
echo "Status:  launchctl print $DOMAIN/$LABEL | grep -E 'state|pid'"
echo "Log:     tail -f \"$COLLECTOR_DIR/logs/collector.log\""
