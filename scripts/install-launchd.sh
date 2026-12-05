#!/usr/bin/env bash
set -euo pipefail

PLIST_LABEL="com.local.mac-metatft.sync"
PLIST_PATH="$HOME/Library/LaunchAgents/${PLIST_LABEL}.plist"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${PROJECT_DIR}/data/logs"
NODE_BIN="$(command -v node || echo "/opt/homebrew/bin/node")"
NPM_BIN="$(command -v npm || echo "/opt/homebrew/bin/npm")"
BIN_DIR="$(dirname "$NODE_BIN")"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl unload "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "Đã gỡ dịch vụ đồng bộ ngầm macOS (${PLIST_LABEL})."
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents" "$LOG_DIR"

cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${PLIST_LABEL}</string>
  <key>WorkingDirectory</key>
  <string>${PROJECT_DIR}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${BIN_DIR}:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>ProgramArguments</key>
  <array>
    <string>${NPM_BIN}</string>
    <string>run</string>
    <string>sync</string>
  </array>
  <key>StartInterval</key>
  <integer>7200</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/launchd-sync.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/launchd-sync.err.log</string>
</dict>
</plist>
EOF

launchctl unload "$PLIST_PATH" 2>/dev/null || true
launchctl load "$PLIST_PATH"

echo "Đã cài đặt dịch vụ ngầm macOS thành công!"
echo "- Tự động cập nhật đội hình Meta mỗi 2 giờ ngay cả khi đóng cửa sổ App."
echo "- File log: ${LOG_DIR}/launchd-sync.log"
echo "- Gỡ cài đặt bất kỳ lúc nào bằng lệnh: npm run daemon:uninstall"
