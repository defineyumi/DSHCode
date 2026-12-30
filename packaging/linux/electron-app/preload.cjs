/**
 * DeepSeek Harness Code — 自绘标题栏（Electron preload）。
 *
 * 桌面窗口使用 `titleBarStyle: 'hidden'` + `titleBarOverlay`：原生最小化/
 * 最大化/关闭按钮由 Window Controls Overlay 保留，其余标题栏区域由本脚本注入：
 * - 左侧显示 DSHCode 鲸鱼图标与左对齐产品名（不再居中显示窗口标题）；
 * - 颜色复用 DSH 主题令牌，暗色/亮色与官方面板切换同步；
 * - 为标题栏留出 36px 内容区，避免遮挡应用顶部；
 * - Linux 隐藏标题栏后系统不再提供标题栏拖动，因此拖动由 pointer 事件 +
 *   主进程 `window-drag-*` IPC 实现；原生窗口按钮和边缘缩放仍由系统处理。
 *
 * preload 运行在 sandboxed/isolated renderer 中，只使用 ipcRenderer 与 DOM API；
 * 不向页面暴露额外能力。作者 ddj 2026年12月30号
 */
'use strict'

const { ipcRenderer } = require('electron')

const TITLEBAR_ID = 'dsh-desktop-titlebar'
const STYLE_ID = 'dsh-desktop-titlebar-style'
const CHROME_ATTR = 'data-dsh-desktop-chrome'
const TITLEBAR_HEIGHT = 36
const PRODUCT_NAME = 'DeepSeek Harness Code'
const DRAG_THRESHOLD_MS = 350
const DRAG_THRESHOLD_PX = 6

/** @type {HTMLElement | null} 当前注入的标题栏。 */
let titlebar = null
/** @type {{pointerId:number,lastX:number,lastY:number,frame:number} | null} 当前拖动会话。 */
let drag = null
/** @type {number} 主题同步去抖计时器。 */
let themeTimer = 0
/** @type {string} 最近一次发给主进程的配色，避免重复 IPC。 */
let lastThemeKey = ''
/** @type {boolean} 标题栏就绪通知只发送一次。 */
let readySent = false
/** @type {{time:number,x:number,y:number} | null} 上次按下记录，用于双击最大化。 */
let lastPointerDown = null

/**
 * 仅在主框架运行：iframe 不注入标题栏、不向主进程发送窗口事件。
 * @returns {boolean}
 */
function isTopFrame() {
  try {
    return window.top === window
  } catch {
    return false
  }
}

/** 给根元素打上布局标记；body 顶部留白由注入 CSS 根据该标记生效。 */
function ensureChromeRoot() {
  try {
    const root = document.documentElement
    if (!root) return
    if (root.getAttribute(CHROME_ATTR) !== '1') root.setAttribute(CHROME_ATTR, '1')
  } catch {
    /* 根节点尚未创建时等待下一轮挂载 */
  }
}

/** 注入标题栏及顶部留白样式（只注入一次）。 */
function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return
  const parent = document.head || document.documentElement
  if (!parent) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    :root { --dsh-desktop-titlebar-height: ${TITLEBAR_HEIGHT}px; }
    html[${CHROME_ATTR}], html[${CHROME_ATTR}] body { height: 100% !important; }
    html[${CHROME_ATTR}] body {
      box-sizing: border-box !important;
      padding-top: var(--dsh-desktop-titlebar-height) !important;
    }
    html[${CHROME_ATTR}] #root { height: 100% !important; }
    #${TITLEBAR_ID} {
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      height: var(--dsh-desktop-titlebar-height) !important;
      box-sizing: border-box !important;
      z-index: 2147483000 !important;
      display: flex !important;
      align-items: center !important;
      gap: 8px !important;
      margin: 0 !important;
      padding: 0 calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)) 0 10px !important;
      background: var(--dsh-cw-panel, var(--dsw-alias-bg-layer-1, #0f1116)) !important;
      color: var(--dsh-cw-text, var(--dsw-alias-label-primary, #cbd2dd)) !important;
      border-bottom: 1px solid var(--dsh-cw-line, var(--dsw-alias-border-l1, #1c212a)) !important;
      font-family: var(--dsw-font-family, Inter, "Noto Sans", system-ui, -apple-system, "Segoe UI", sans-serif) !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      line-height: 1 !important;
      user-select: none !important;
      -webkit-user-select: none !important;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
      touch-action: none !important;
      cursor: default !important;
      pointer-events: auto !important;
    }
    #${TITLEBAR_ID} * { pointer-events: none !important; }
    #${TITLEBAR_ID} .dsh-desktop-titlebar-logo {
      flex: 0 0 auto !important;
      display: block !important;
      width: 24px !important;
      height: 24px !important;
      object-fit: contain !important;
      border-radius: 5px !important;
      -webkit-user-drag: none !important;
    }
    #${TITLEBAR_ID} .dsh-desktop-titlebar-name {
      flex: 0 1 auto !important;
      min-width: 0 !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
      line-height: 18px !important;
    }
  `
  parent.appendChild(style)
}

/**
 * 等待 body 出现后立即挂载标题栏（不等待模块脚本执行完的 DOMContentLoaded）。
 * @param {() => void} callback 回调
 */
function waitForBody(callback) {
  if (document.body) {
    callback()
    return
  }
  let done = false
  let observer = null
  const finish = () => {
    if (done || !document.body) return
    done = true
    try { observer?.disconnect() } catch { /* 已被移除 */ }
    document.removeEventListener('DOMContentLoaded', finish)
    callback()
  }
  try {
    observer = new MutationObserver(finish)
    observer.observe(document.documentElement || document, { childList: true, subtree: !document.documentElement })
  } catch {
    observer = null
  }
  document.addEventListener('DOMContentLoaded', finish, { once: true })
}

/**
 * 读取标题栏当前实际颜色（含 DSH 主题令牌解析结果）。
 * @returns {{color:string,symbolColor:string}}
 */
function titlebarColors() {
  const dark = Boolean(document.body?.hasAttribute('data-ds-dark-theme'))
  const fallbackBg = dark ? '#0f1116' : '#ffffff'
  const fallbackFg = dark ? '#cbd2dd' : '#344155'
  const usable = (value) => typeof value === 'string' && value && value !== 'transparent' && value !== 'rgba(0, 0, 0, 0)'
  try {
    if (!titlebar) return { color: fallbackBg, symbolColor: fallbackFg }
    const computed = getComputedStyle(titlebar)
    return {
      color: usable(computed.backgroundColor) ? computed.backgroundColor : fallbackBg,
      symbolColor: usable(computed.color) ? computed.color : fallbackFg,
    }
  } catch {
    return { color: fallbackBg, symbolColor: fallbackFg }
  }
}

/** 把当前标题栏配色同步给主进程，用于 Window Controls Overlay 的原生按钮。 */
function syncTheme() {
  if (!titlebar || !titlebar.isConnected) return
  const { color, symbolColor } = titlebarColors()
  const key = color + '|' + symbolColor
  if (key === lastThemeKey) return
  lastThemeKey = key
  ipcRenderer.send('dsh-desktop:titlebar-theme', { color, symbolColor, height: TITLEBAR_HEIGHT })
}

/** 50ms 去抖后的主题同步（主题/布局变化通常成组到来）。 */
function scheduleThemeSync() {
  if (themeTimer) return
  themeTimer = setTimeout(() => {
    themeTimer = 0
    syncTheme()
  }, 50)
}

/** 监听主题、工作台布局与样式变化；同时补齐可能被清理的根标记。 */
function observeTheme() {
  try {
    const observer = new MutationObserver(() => {
      ensureChromeRoot()
      scheduleThemeSync()
    })
    if (document.documentElement) observer.observe(document.documentElement, { attributes: true })
    if (document.body) observer.observe(document.body, { attributes: true })
  } catch {
    /* 观察不可用不影响主题初始同步 */
  }
  try {
    window.addEventListener('edrv:theme-change', scheduleThemeSync)
  } catch {
    /* 页面环境无事件机制时忽略 */
  }
  try {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener?.('change', scheduleThemeSync)
  } catch {
    /* 旧环境没有 matchMedia 监听 */
  }
}

/**
 * 是否落在原生窗口按钮（Window Controls Overlay）区域；该区域由系统接管，
 * 不应启动自绘拖动。Linux 下控制按钮在右侧。
 * @param {number} clientX 视口横坐标
 * @returns {boolean}
 */
function inNativeControlsArea(clientX) {
  const overlay = navigator.windowControlsOverlay
  if (overlay && overlay.visible === true) {
    try {
      const rect = overlay.getTitlebarAreaRect()
      if (rect && rect.width > 0) return clientX < rect.x || clientX >= rect.x + rect.width
    } catch {
      /* API 不可用时按整条标题栏可拖动处理 */
    }
  }
  return false
}

/** 结束一次拖动会话，发送最后一次位置并通知主进程停止拖动。 */
function endDrag() {
  if (!drag) return
  const current = drag
  drag = null
  if (current.frame) {
    try { cancelAnimationFrame(current.frame) } catch { /* 窗口关闭 */ }
  }
  try {
    if (titlebar?.hasPointerCapture(current.pointerId)) titlebar.releasePointerCapture(current.pointerId)
  } catch {
    /* 捕获已释放 */
  }
  ipcRenderer.send('dsh-desktop:window-drag-move', { screenX: current.lastX, screenY: current.lastY })
  ipcRenderer.send('dsh-desktop:window-drag-end')
}

/** 右键/原生按钮区域不启动拖动，忽略非左键与次级指针。 */
function canStartDrag(event) {
  if (event.button !== 0 || event.isPrimary === false) return false
  if (inNativeControlsArea(event.clientX)) return false
  const target = event.target
  if (target && typeof target.closest === 'function' && target.closest('button, a, input, select, textarea')) return false
  return true
}

/**
 * 标题栏 pointerdown：启动自绘拖动；连续两次同点按下切换最大化。
 * @param {PointerEvent} event 指针事件
 */
function onPointerDown(event) {
  if (!canStartDrag(event)) return
  const now = performance.now()
  if (
    lastPointerDown
    && now - lastPointerDown.time < DRAG_THRESHOLD_MS
    && Math.hypot(event.screenX - lastPointerDown.x, event.screenY - lastPointerDown.y) < DRAG_THRESHOLD_PX
  ) {
    lastPointerDown = null
    ipcRenderer.send('dsh-desktop:window-toggle-maximize')
    return
  }
  lastPointerDown = { time: now, x: event.screenX, y: event.screenY }
  if (drag) endDrag()
  drag = { pointerId: event.pointerId, lastX: event.screenX, lastY: event.screenY, frame: 0 }
  try { titlebar?.setPointerCapture(event.pointerId) } catch { /* 捕获可选 */ }
  ipcRenderer.send('dsh-desktop:window-drag-start', {
    screenX: event.screenX,
    screenY: event.screenY,
    localX: event.clientX,
    localY: event.clientY,
    contentWidth: window.innerWidth,
  })
}

/**
 * 标题栏 pointermove：每帧最多向主进程发送一次光标位置。
 * @param {PointerEvent} event 指针事件
 */
function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return
  if (event.buttons === 0) {
    endDrag()
    return
  }
  drag.lastX = event.screenX
  drag.lastY = event.screenY
  if (drag.frame) return
  drag.frame = requestAnimationFrame(() => {
    if (!drag) return
    drag.frame = 0
    ipcRenderer.send('dsh-desktop:window-drag-move', { screenX: drag.lastX, screenY: drag.lastY })
  })
}

/** 指针释放/取消时结束拖动。 */
function onPointerUp(event) {
  if (!drag || (event && event.pointerId !== drag.pointerId)) return
  endDrag()
}

/** 给标题栏绑定自绘拖动事件。 */
function bindTitlebarEvents(bar) {
  bar.addEventListener('pointerdown', onPointerDown)
  bar.addEventListener('pointermove', onPointerMove)
  bar.addEventListener('pointerup', onPointerUp)
  bar.addEventListener('pointercancel', onPointerUp)
  bar.addEventListener('lostpointercapture', onPointerUp)
}

/** 异步加载标题栏鲸鱼图标（主进程以 data URL 提供，避免 renderer 访问本地文件）。 */
function loadTitlebarIcon(img) {
  try {
    const request = ipcRenderer.invoke('dsh-desktop:titlebar-icon')
    if (!request || typeof request.then !== 'function') return
    request.then((url) => {
      if (typeof url === 'string' && url.startsWith('data:image/') && img.isConnected) img.src = url
    }).catch(() => { /* 图标缺失时仅显示文字 */ })
  } catch {
    /* IPC 不可用时仅显示文字 */
  }
}

/** 挂载标题栏（body 就绪后尽早执行）。 */
function mountTitlebar() {
  if (!document.body) return
  ensureChromeRoot()
  ensureStyle()
  let bar = document.getElementById(TITLEBAR_ID)
  if (!bar) {
    bar = document.createElement('div')
    bar.id = TITLEBAR_ID
    bar.setAttribute('role', 'banner')
    bar.setAttribute('aria-label', '窗口标题栏')
    const logo = document.createElement('img')
    logo.className = 'dsh-desktop-titlebar-logo'
    logo.alt = ''
    logo.draggable = false
    const name = document.createElement('span')
    name.className = 'dsh-desktop-titlebar-name'
    name.textContent = PRODUCT_NAME
    bar.append(logo, name)
    document.body.appendChild(bar)
    loadTitlebarIcon(logo)
  }
  if (titlebar !== bar) {
    titlebar = bar
    bindTitlebarEvents(bar)
  }
  // 初次同步不走 rAF，避免窗口尚未显示时被节流；随后补几次同步等待主题 CSS 生效。
  syncTheme()
  observeTheme()
  for (const delay of [200, 800, 2000]) setTimeout(scheduleThemeSync, delay)
  if (!readySent) {
    readySent = true
    ipcRenderer.send('dsh-desktop:titlebar-ready')
  }
}

if (isTopFrame()) {
  try {
    ensureChromeRoot()
    ensureStyle()
    waitForBody(mountTitlebar)
  } catch (error) {
    // preload 的界面增强失败不应阻塞 DSH 主页面加载。
  }
}
