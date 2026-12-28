/**
 * Linux 桌面应用打包契约：独立 Electron 窗口身份、启动器优先 Electron、图标有效。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** @param relative 相对本测试文件的路径 @returns UTF-8 文本 */
function textOf(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), 'utf8')
}

describe('Linux Electron desktop packaging', () => {
  it('Electron 壳使用 dsh-desktop 自有应用身份与桌面项', () => {
    const main = textOf('../packaging/linux/electron-app/main.cjs')
    expect(main).toContain("const APP_ID = 'dsh-desktop'")
    expect(main).toContain("const DESKTOP_NAME = 'dsh-desktop.desktop'")
    expect(main).toContain('app.setName(APP_ID)')
    expect(main).toContain('app.setDesktopName(DESKTOP_NAME)')
    expect(main).toContain('new BrowserWindow')
    const pkg = JSON.parse(textOf('../packaging/linux/electron-app/package.json'))
    expect(pkg.main).toBe('main.cjs')
    expect(pkg.productName).toBe('DeepSeek Harness Code')
  })

  it('安装器写入匹配的 StartupWMClass 并安装 Electron 壳与图标', () => {
    const installer = textOf('../packaging/linux/install-desktop.sh')
    expect(installer).toContain('StartupWMClass=dsh-desktop')
    expect(installer).toContain('ICON_PATH="$ICON_DIR/dsh-desktop.png"')
    expect(installer).toContain('packaging/linux/electron-app')
    expect(installer).toContain('"$APP_SOURCE_DIR/main.cjs"')
    expect(installer).toContain('install_electron_runtime')
  })

  it('启动器优先 Electron 独立窗口并保留浏览器退化路径；图标是有效 PNG', () => {
    const launcher = textOf('../packaging/linux/dsh-desktop')
    expect(launcher).toContain('launch_electron_window')
    expect(launcher).toContain('--url-file=$URL_FILE')
    expect(launcher).toContain('microsoft-edge')
    const icon = readFileSync(new URL('../packaging/linux/electron-app/icon.png', import.meta.url))
    expect(icon.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  })
})
