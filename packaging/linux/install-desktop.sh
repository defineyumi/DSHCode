#!/bin/bash
# 安装 DeepSeek Harness Code 的 Linux 独立桌面应用（Electron 窗口）、图标和应用菜单项。
# 可重复执行；不会修改 DSH 本体或 profile。
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BIN_DIR="${XDG_BIN_HOME:-$HOME/.local/bin}"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
APPLICATIONS_DIR="$DATA_HOME/applications"
ICON_DIR="$DATA_HOME/icons"
ICON_PATH="$ICON_DIR/dsh-desktop.png"
APP_ID="dsh-desktop"
DESKTOP_DIR="${XDG_DESKTOP_DIR:-$(xdg-user-dir DESKTOP 2>/dev/null || true)}"
APP_SOURCE_DIR="$REPO_DIR/packaging/linux/electron-app"
DESKTOP_APP_DIR="$DATA_HOME/dsh-desktop/app"
ELECTRON_DIR="$DATA_HOME/dsh-desktop/electron"
ELECTRON_OVERRIDE_FILE="$DATA_HOME/dsh-desktop/electron-path"

for required in \
  "$REPO_DIR/packaging/linux/dsh-desktop" \
  "$APP_SOURCE_DIR/main.cjs" \
  "$APP_SOURCE_DIR/preload.cjs" \
  "$APP_SOURCE_DIR/package.json" \
  "$APP_SOURCE_DIR/icon.png"; do
  [ -f "$required" ] || { echo "找不到 $required" >&2; exit 1; }
done

install -d "$BIN_DIR" "$APPLICATIONS_DIR" "$ICON_DIR" "$DESKTOP_APP_DIR"
install -m 755 "$REPO_DIR/packaging/linux/dsh-desktop" "$BIN_DIR/dsh-desktop"
install -m 644 "$APP_SOURCE_DIR/icon.png" "$ICON_PATH"
install -m 644 "$APP_SOURCE_DIR/main.cjs" "$APP_SOURCE_DIR/preload.cjs" "$APP_SOURCE_DIR/package.json" "$APP_SOURCE_DIR/icon.png" "$DESKTOP_APP_DIR/"

# 尽量从本机 Electron 缓存安装运行时（npm 缓存的 electron-v*-linux-*.zip）；
# 也可通过安装时的 DSH_DESKTOP_ELECTRON 指定已有 Electron。
install_electron_runtime() {
  if [ -n "${DSH_DESKTOP_ELECTRON:-}" ]; then
    if [ -x "$DSH_DESKTOP_ELECTRON" ]; then
      printf '%s\n' "$DSH_DESKTOP_ELECTRON" > "$ELECTRON_OVERRIDE_FILE"
      chmod 600 "$ELECTRON_OVERRIDE_FILE" 2>/dev/null || true
      echo "Electron 运行时：使用指定的 $DSH_DESKTOP_ELECTRON"
      return 0
    fi
    echo "警告：DSH_DESKTOP_ELECTRON=$DSH_DESKTOP_ELECTRON 不可执行，继续自动探测" >&2
  fi
  if [ -x "$ELECTRON_DIR/electron" ]; then
    echo "Electron 运行时：$ELECTRON_DIR"
    return 0
  fi
  local arch
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64|arm64) arch=arm64 ;;
    armv7l) arch=armv7l ;;
    *) arch=x64 ;;
  esac
  local cache_root="${XDG_CACHE_HOME:-$HOME/.cache}/electron"
  local zip=""
  if [ -d "$cache_root" ]; then
    zip="$(find "$cache_root" -maxdepth 2 -type f -name "electron-v*-linux-${arch}.zip" 2>/dev/null | sort -V | tail -n 1 || true)"
  fi
  if [ -n "$zip" ] && command -v unzip >/dev/null 2>&1; then
    local tmp
    tmp="$(mktemp -d)"
    if unzip -q "$zip" -d "$tmp" && [ -x "$tmp/electron" ]; then
      rm -rf "$ELECTRON_DIR"
      mkdir -p "$(dirname "$ELECTRON_DIR")"
      mv "$tmp" "$ELECTRON_DIR"
      chmod 755 "$ELECTRON_DIR/electron" 2>/dev/null || true
      echo "Electron 运行时：已从本机缓存安装 $zip"
      return 0
    fi
    rm -rf "$tmp"
    echo "警告：解压 Electron 缓存失败：$zip" >&2
  fi
  if command -v electron >/dev/null 2>&1; then
    echo "Electron 运行时：使用系统 $(command -v electron)"
    return 0
  fi
  echo "警告：未找到 Electron 运行时，桌面图标将退化为 Edge/Chrome 的 --app 窗口。" >&2
  echo "      可安装 electron，或在安装时设置 DSH_DESKTOP_ELECTRON=/path/to/electron。" >&2
  return 0
}
install_electron_runtime

# 旧版安装器使用 deepseek-harness-code.desktop；迁移到 dsh-desktop.desktop，避免出现两个图标。
LEGACY_DESKTOP="$APPLICATIONS_DIR/deepseek-harness-code.desktop"
if [ -f "$LEGACY_DESKTOP" ] && grep -qF "$BIN_DIR/dsh-desktop" "$LEGACY_DESKTOP"; then
  rm -f "$LEGACY_DESKTOP"
fi

write_desktop() {
  local path="$1"
  cat > "$path" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=DeepSeek Harness Code
GenericName=IDE
Comment=Standalone DeepSeek Harness Code IDE (Electron desktop app)
Comment[zh_CN]=DeepSeek Harness Code 独立 IDE 桌面应用（Electron 窗口）
Exec=$BIN_DIR/dsh-desktop
TryExec=$BIN_DIR/dsh-desktop
Icon=$ICON_PATH
Terminal=false
Categories=Development;IDE;
StartupNotify=false
StartupWMClass=dsh-desktop
Keywords=DSH;DSHCode;DeepSeek;IDE;Editor;
EOF
  chmod 755 "$path"
}

write_desktop "$APPLICATIONS_DIR/$APP_ID.desktop"

if [ -n "$DESKTOP_DIR" ] && [ -d "$DESKTOP_DIR" ]; then
  DESKTOP_FILE="$DESKTOP_DIR/DeepSeek Harness Code.desktop"
  write_desktop "$DESKTOP_FILE"
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_FILE" metadata::trusted true >/dev/null 2>&1 || true
  fi
fi

if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$APPLICATIONS_DIR/$APP_ID.desktop" || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPLICATIONS_DIR" >/dev/null 2>&1 || true
fi

echo "已安装："
echo "  启动器  $BIN_DIR/dsh-desktop"
echo "  应用壳  $DESKTOP_APP_DIR（Electron）"
echo "  图标    $ICON_PATH"
echo "  应用项  $APPLICATIONS_DIR/$APP_ID.desktop"
if [ -n "$DESKTOP_DIR" ] && [ -d "$DESKTOP_DIR" ]; then
  echo "  桌面图标  $DESKTOP_DIR/DeepSeek Harness Code.desktop"
fi
echo
echo "请确保 DSH 的 dsh 命令在桌面会话的 PATH 中（或设置 DSH_DESKTOP_BIN=/path/to/dsh）。"
echo "若桌面图标提示不受信任：右键 → 允许启动，或执行 gio set \"<desktop file>\" metadata::trusted true"
