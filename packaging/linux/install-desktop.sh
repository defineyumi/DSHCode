#!/bin/bash
# 安装 DeepSeek Harness Code 的 Linux 桌面启动器、图标和应用菜单项。
# 可重复执行；不会修改 DSH 本体或 profile。
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BIN_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
APP_DIR="$DATA_HOME/applications"
ICON_DIR="$DATA_HOME/icons"
ICON_PATH="$ICON_DIR/dshcode.svg"
APP_ID="deepseek-harness-code"
DESKTOP_DIR="${XDG_DESKTOP_DIR:-$(xdg-user-dir DESKTOP 2>/dev/null || true)}"

[ -f "$REPO_DIR/packaging/linux/dsh-desktop" ] || { echo "找不到 $REPO_DIR/packaging/linux/dsh-desktop" >&2; exit 1; }
[ -f "$REPO_DIR/assets/icon.svg" ] || { echo "找不到 $REPO_DIR/assets/icon.svg" >&2; exit 1; }

install -d "$BIN_DIR" "$APP_DIR" "$ICON_DIR"
install -m 755 "$REPO_DIR/packaging/linux/dsh-desktop" "$BIN_DIR/dsh-desktop"
install -m 644 "$REPO_DIR/assets/icon.svg" "$ICON_PATH"

write_desktop() {
  local path="$1"
  cat > "$path" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=DeepSeek Harness Code
Comment=Start DeepSeek Harness Code standalone service in an app window
Comment[zh_CN]=启动 DeepSeek Harness Code 独立服务（无浏览器栏的应用窗口）
Exec=$BIN_DIR/dsh-desktop
TryExec=$BIN_DIR/dsh-desktop
Icon=$ICON_PATH
Terminal=false
Categories=Development;IDE;
StartupNotify=false
EOF
  chmod 755 "$path"
}

write_desktop "$APP_DIR/$APP_ID.desktop"

if [ -n "$DESKTOP_DIR" ] && [ -d "$DESKTOP_DIR" ]; then
  DESKTOP_FILE="$DESKTOP_DIR/DeepSeek Harness Code.desktop"
  write_desktop "$DESKTOP_FILE"
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_FILE" metadata::trusted true >/dev/null 2>&1 || true
  fi
fi

if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$APP_DIR/$APP_ID.desktop" || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true
fi

echo "已安装："
echo "  启动器  $BIN_DIR/dsh-desktop"
echo "  图标    $ICON_PATH"
echo "  应用项  $APP_DIR/$APP_ID.desktop"
if [ -n "$DESKTOP_DIR" ] && [ -d "$DESKTOP_DIR" ]; then
  echo "  桌面图标  $DESKTOP_DIR/DeepSeek Harness Code.desktop"
fi
echo
echo "请确保 DSH 的 dsh 命令在桌面会话的 PATH 中（或设置 DSH_DESKTOP_BIN=/path/to/dsh）。"
echo "若桌面图标提示不受信任：右键 → 允许启动，或执行 gio set \"<desktop file>\" metadata::trusted true"
