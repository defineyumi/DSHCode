/**
 * DeepSeek Harness Code — Linux 独立桌面应用外壳（Electron 主进程）。
 *
 * 由 ~/.local/bin/dsh-desktop 在确认 3080 上的 DSH 服务可用后启动，加载启动 URL。
 * 窗口使用独立的 WM_CLASS / 桌面项（dsh-desktop.desktop）与图标，不再借用
 * Edge/Chrome 的 --app 窗口，因此 Ubuntu Dock 显示 DSHCode 自己的应用图标。
 *
 * 约定：
 * - URL 通过 --url-file 传入（避免 token 出现在进程参数里）；也接受 --url。
 * - 单实例：重复点击桌面图标会聚焦已有窗口；若启动 URL 变化则重新加载。
 * - 外部 http(s)/mailto 链接交给系统默认浏览器，不把 IDE 窗口导航走。
 * - 用户数据持久化在 ~/.config/dsh-desktop，页签/主题等本地状态可跨启动保留。
 */
'use strict'

const { app, BrowserWindow, Menu, dialog, nativeTheme, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

/** 应用身份：必须与桌面项 dsh-desktop.desktop 和 StartupWMClass 保持一致。 */
const APP_ID = 'dsh-desktop'
const APP_NAME = 'DeepSeek Harness Code'
const DESKTOP_NAME = 'dsh-desktop.desktop'

app.setName(APP_ID)
if (typeof app.setDesktopName === 'function') app.setDesktopName(DESKTOP_NAME)
app.setPath('userData', path.join(app.getPath('appData'), APP_ID))

/**
 * 读取命令行开关值，支持 `--name=value` 与 `--name value` 两种写法。
 * @param argv {string[]}
 * @param name {string}
 * @returns {string | undefined}
 */
function argOf(argv, name) {
  const prefix = name + '='
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === name) return argv[i + 1]
    if (typeof arg === 'string' && arg.startsWith(prefix)) return arg.slice(prefix.length)
  }
  return undefined
}

/** @returns {string} 未显式指定时使用的启动 URL 文件（启动器状态目录）。 */
function defaultUrlFile() {
  const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state')
  return path.join(stateHome, 'dsh-desktop', 'url')
}

/** @param file {string | undefined} @returns {string | undefined} */
function readUrlFile(file) {
  if (!file) return undefined
  try {
    const text = fs.readFileSync(file, 'utf8').trim()
    if (!text) return undefined
    return text.split(/\s+/)[0]
  } catch {
    return undefined
  }
}

/** @param raw {unknown} @returns {string | null} 仅接受 http(s) URL。 */
function normalizeAppUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

/** @param value {string} @returns {string} */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** @type {BrowserWindow | null} */
let mainWindow = null
/** @type {string | null} 最近一次加载的启动 URL（含 token）。 */
let currentUrl = null
/** @type {string | null} 当前 DSH 页面的 origin；外链判断以它为准。 */
let appOrigin = null
/** @type {string} 启动时使用的 URL 文件路径（供二次启动重新读取）。 */
const urlFile = argOf(process.argv, '--url-file') || process.env.DSH_DESKTOP_URL_FILE || defaultUrlFile()

/**
 * 判断 URL 是否属于当前 DSH 应用。
 * @param url {string}
 * @returns {boolean}
 */
function isAppUrl(url) {
  try {
    return appOrigin !== null && new URL(url).origin === appOrigin
  } catch {
    return false
  }
}

/**
 * 外部链接交给系统默认程序；只放行 http(s) 与 mailto。
 * @param url {string}
 */
function openExternal(url) {
  if (!/^(https?:|mailto:)/i.test(url)) return
  void shell.openExternal(url).catch(() => {})
}

/**
 * 连接失败时的本地错误页面（带重试入口，不依赖服务）。
 * @param target {string}
 * @param detail {string}
 * @returns {string}
 */
function errorPageHtml(target, detail) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>${escapeHtml(APP_NAME)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f5f7f6; color: #1f2933; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  @media (prefers-color-scheme: dark) { body { background: #161b19; color: #e6ece9; } a { color: #7fe0b8; } }
  main { max-width: 560px; padding: 32px; }
  h1 { font-size: 22px; font-weight: 600; margin: 0 0 12px; }
  p { line-height: 1.6; color: #5b6770; }
  @media (prefers-color-scheme: dark) { p { color: #9aa8a2; } }
  a { display: inline-flex; margin-top: 8px; padding: 8px 18px; border-radius: 8px; background: #1f6f54; color: #fff; text-decoration: none; }
</style></head>
<body><main>
  <h1>无法连接到 ${escapeHtml(APP_NAME)} 服务</h1>
  <p>${escapeHtml(detail || '请确认 3080 端口上的 DSH 服务正在运行。')}</p>
  <p><a href="${escapeHtml(target)}">重试</a></p>
</main></body></html>`
}

/**
 * 加载一个应用 URL，并记录当前 origin。
 * @param url {string}
 */
function loadAppUrl(url) {
  const normalized = normalizeAppUrl(url)
  if (!normalized) return
  currentUrl = normalized
  try {
    appOrigin = new URL(normalized).origin
  } catch {
    appOrigin = null
  }
  if (!mainWindow) {
    mainWindow = createWindow()
  }
  void mainWindow.loadURL(normalized).catch(() => {})
}

/**
 * 创建主窗口（只调用一次）。
 * @returns {BrowserWindow}
 */
function createWindow() {
  const iconPath = path.join(__dirname, 'icon.png')
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    show: false,
    title: APP_NAME,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#161b19' : '#ffffff',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })
  win.once('ready-to-show', () => {
    win.maximize()
    win.show()
  })

  // 页面内 target=_blank / window.open：同源在当前窗口打开，外部链接交给系统浏览器。
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) {
      void win.loadURL(url).catch(() => {})
    } else {
      openExternal(url)
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url) || url.startsWith('data:') || url.startsWith('about:')) return
    event.preventDefault()
    openExternal(url)
  })
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return
    if (validatedURL.startsWith('data:') || validatedURL.startsWith('about:')) return
    const target = currentUrl || 'http://127.0.0.1:3080/'
    const detail = '请确认 3080 端口上的 DSH 服务正在运行（' + (errorDescription || '加载失败') + '）。'
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(errorPageHtml(target, detail))).catch(() => {})
  })
  win.on('closed', () => {
    mainWindow = null
  })
  return win
}

/** 安装精简菜单：隐藏菜单栏，但保留编辑/B 复制粘贴、缩放与开发者工具快捷键。 */
function installMenu() {
  const template = [
    {
      label: '编辑',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** 从本次进程参数解析启动 URL；优先 --url，其次 --url-file，再回退默认状态文件。 */
function initialUrl() {
  const args = process.argv
  return normalizeAppUrl(
    argOf(args, '--url')
    || process.env.DSH_DESKTOP_URL
    || readUrlFile(argOf(args, '--url-file') || process.env.DSH_DESKTOP_URL_FILE || urlFile)
  )
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    const args = commandLine
    const nextUrl = normalizeAppUrl(
      argOf(args, '--url')
      || readUrlFile(argOf(args, '--url-file') || urlFile)
    )
    if (nextUrl && nextUrl !== currentUrl) loadAppUrl(nextUrl)
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    } else if (nextUrl) {
      loadAppUrl(nextUrl)
    }
  })

  app.whenReady().then(() => {
    if (typeof app.setAboutPanelOptions === 'function') {
      app.setAboutPanelOptions({ applicationName: APP_NAME, applicationVersion: app.getVersion() })
    }
    installMenu()
    const url = initialUrl()
    if (!url) {
      dialog.showErrorBox(APP_NAME, '找不到 DSH 启动地址。请关闭本窗口后重新点击桌面图标启动。')
      app.quit()
      return
    }
    loadAppUrl(url)
  })

  app.on('activate', () => {
    if (mainWindow) return
    const url = initialUrl()
    if (url) loadAppUrl(url)
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
