/**
 * Cursor-style workbench mode for the whole DSH Web client.
 *
 * The workbench is a layout skin over DSH's existing three-column AppFrame:
 * - DeepSeek Harness Code's file explorer + Monaco editor are placed in the left/center;
 * - the official Conversation panel is moved into a fixed right Agent column;
 * - the official navigation sidebar is hidden (file navigation is the left column).
 *
 * The actual geometry lives in styles/workbench.css and is gated by the
 * `data-dsh-cursor-workbench` attribute on <html>, so disabling this plugin (or
 * discarding the effect) restores the stock DSH layout without touching files
 * owned by DSH. Colors follow DSH's active light/dark theme; this module never
 * overrides the user's theme preference.
 */

/** Document marker consumed by styles/workbench.css. */
export const WORKBENCH_ATTR = 'data-dsh-cursor-workbench'

/** localStorage key holding the user's preferred Agent column width in px. */
const AGENT_WIDTH_KEY = 'dsh-cursorlike.workbench.agentWidth.v1'

/** Smallest Agent column the drag handle allows. */
export const AGENT_MIN_WIDTH = 280
/** Minimum space kept for the center editor while sizing the Agent column. */
export const AGENT_MIN_CENTER = 380

/**
 * Compute the largest Agent width that still leaves AGENT_MIN_CENTER for the
 * editor. There is no fixed upper bound: wider windows let the Agent column grow
 * further, while the center editor always keeps its reserve. The explorer may
 * consume most of a narrow window, so the result is never below AGENT_MIN_WIDTH
 * (the center simply keeps what is left).
 * @param viewport Viewport/frame width in px.
 * @param explorerWidth Current DeepSeek Harness Code explorer width in px.
 * @returns Maximum Agent width in px.
 */
export function maxAgentWidth(viewport: number, explorerWidth: number): number {
  return Math.max(AGENT_MIN_WIDTH, Math.floor(viewport - explorerWidth - AGENT_MIN_CENTER))
}

/**
 * Clamp a preferred Agent width to the current window/explorer geometry.
 * @param value Preferred width in px.
 * @param viewport Viewport/frame width in px.
 * @param explorerWidth Current DeepSeek Harness Code explorer width in px.
 * @returns Displayable Agent width in px.
 */
export function clampAgentWidth(value: number, viewport: number, explorerWidth: number): number {
  const max = maxAgentWidth(viewport, explorerWidth)
  const numeric = Number.isFinite(value) ? value : AGENT_MIN_WIDTH
  return Math.min(max, Math.max(AGENT_MIN_WIDTH, Math.round(numeric)))
}

/**
 * Bind the workbench page shortcuts that DSH's Web profile leaves unbound or
 * binds to the now-hidden stock sidebar.
 *
 * - Mod+S: DSH's Web profile deliberately leaves it unbound (browsers claim it
 *   for "Save page"), while DeepSeek Harness Code's desktop profiles bind it. Without this
 *   handler a manual save on the Web/VS Code surface would be impossible.
 * - Mod+B: the stock shortcut toggles the official sidebar, which the workbench
 *   hides; Cursor's primary sidebar is the file explorer, so Mod+B toggles the
 *   DeepSeek Harness Code explorer instead (and closes the navigation overlay when open).
 *
 * Only events while an editor view exists are claimed; inputs outside the
 * editor keep their native/browser behavior.
 * @returns disposer removing the window-level capture listener.
 */
function installWorkbenchShortcuts(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    const target = event.target instanceof Element ? event.target : null
    if (!target || !document.querySelector('[data-edrv-view]')) return
    const inEditor = Boolean(target.closest('[data-edrv-view]'))
    const inputOutsideEditor = !inEditor && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
    if (event.code === 'KeyS' && !event.defaultPrevented) {
      if (inputOutsideEditor) return
      event.preventDefault()
      event.stopPropagation()
      window.dispatchEvent(new CustomEvent('edrv.command.save'))
      return
    }
    if (event.code === 'KeyB' && !event.repeat) {
      if (inputOutsideEditor) return
      event.preventDefault()
      event.stopPropagation()
      if (document.documentElement.getAttribute('data-dsh-cursor-nav') === 'open') {
        const toggle = document.querySelector('[data-dsh-cursor-nav-toggle]')
        if (toggle instanceof HTMLElement) toggle.click()
      } else {
        window.dispatchEvent(new CustomEvent('edrv.command.toggleSidebar'))
      }
    }
  }
  window.addEventListener('keydown', onKeyDown, true)
  return () => { window.removeEventListener('keydown', onKeyDown, true) }
}

/** Read the persisted Agent width; invalid or unavailable storage yields null. */
function readStoredAgentWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(AGENT_WIDTH_KEY)
    if (!raw) return null
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

/** Persist (or clear, when null) the Agent width preference. */
function writeStoredAgentWidth(value: number | null): void {
  try {
    if (value === null) window.localStorage.removeItem(AGENT_WIDTH_KEY)
    else window.localStorage.setItem(AGENT_WIDTH_KEY, String(Math.round(value)))
  } catch {
    // Private mode / storage denied: the width still works for this page.
  }
}

/** Current explorer width; zero before the editor mounts. */
function explorerWidthNow(): number {
  try {
    return document.querySelector('.edrv-sidebar')?.getBoundingClientRect().width ?? 0
  } catch {
    return 0
  }
}

/**
 * Add the fixed resize handle on the left edge of the Agent column.
 *
 * Dragging writes the same `--dsh-cw-agent-width` CSS variable the layout
 * consumes; the width is clamped against the viewport, the explorer width and
 * a minimum editor width, persisted in localStorage, and restored on reload.
 * Keyboard users can resize with ArrowLeft/ArrowRight (Shift for larger steps)
 * or reset with Home; double-clicking also resets to the responsive default.
 * @returns disposer removing the handle and all listeners.
 */
function installAgentResize(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) return () => {}
  const root = document.documentElement
  const handle = document.createElement('div')
  handle.className = 'edrv-wb-agent-resize'
  handle.setAttribute('data-dsh-cursor-agent-resize', '1')
  handle.setAttribute('role', 'separator')
  handle.setAttribute('aria-orientation', 'vertical')
  handle.setAttribute('aria-label', '调整 Agent 栏宽度')
  handle.setAttribute('tabindex', '0')
  handle.title = '拖动调整 Agent 栏宽度 · 双击恢复默认'
  document.body.appendChild(handle)

  let saved: number | null = readStoredAgentWidth()
  let drag: { startX: number; startWidth: number; pointerId: number; moved: boolean } | null = null

  const bounds = (): { viewport: number; explorer: number } => ({
    viewport: window.innerWidth || document.documentElement.clientWidth || 0,
    explorer: explorerWidthNow(),
  })

  const currentWidth = (): number => {
    const column = document.querySelector('[data-slot="root"] > div > div:has([data-slot="main"])')
    const measured = column?.getBoundingClientRect().width ?? 0
    if (measured > 0) return Math.round(measured)
    const declared = parseFloat(getComputedStyle(root).getPropertyValue('--dsh-cw-agent-width'))
    return Number.isFinite(declared) ? Math.round(declared) : 450
  }

  const updateAria = (): void => {
    const { viewport, explorer } = bounds()
    handle.setAttribute('aria-valuemin', String(AGENT_MIN_WIDTH))
    handle.setAttribute('aria-valuemax', String(maxAgentWidth(viewport, explorer)))
    const width = currentWidth()
    handle.setAttribute('aria-valuenow', String(width))
    handle.setAttribute('aria-valuetext', width + ' 像素')
  }

  /** Apply the preferred width (null restores the responsive CSS default). */
  const applyWidth = (value: number | null): number => {
    const { viewport, explorer } = bounds()
    if (value === null) {
      root.style.removeProperty('--dsh-cw-agent-width')
    } else {
      root.style.setProperty('--dsh-cw-agent-width', clampAgentWidth(value, viewport, explorer) + 'px')
    }
    // Read back after the style/layout update for accessibility attributes.
    window.requestAnimationFrame(updateAria)
    return currentWidth()
  }

  if (saved !== null) applyWidth(saved)
  else requestAnimationFrame(updateAria)

  /** Re-clamp a persisted width when the viewport or explorer changes size. */
  const reapply = (): void => {
    if (saved !== null) applyWidth(saved)
    else updateAria()
  }

  let explorerObserver: ResizeObserver | null = null
  let observedExplorer: Element | null = null
  const attachExplorerObserver = (): void => {
    const explorer = document.querySelector('.edrv-sidebar')
    if (!explorer || explorer === observedExplorer) return
    explorerObserver?.disconnect()
    observedExplorer = explorer
    if (typeof ResizeObserver === 'function') {
      explorerObserver = new ResizeObserver(reapply)
      explorerObserver.observe(explorer)
    }
  }
  attachExplorerObserver()
  // The editor view may mount after the plugin; retry briefly to find its explorer.
  let findTries = 0
  const findTimer = window.setInterval(() => {
    attachExplorerObserver()
    if (observedExplorer !== null || ++findTries > 20) window.clearInterval(findTimer)
  }, 500)

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const start = currentWidth()
    drag = { startX: event.clientX, startWidth: start, pointerId: event.pointerId, moved: false }
    try { handle.setPointerCapture(event.pointerId) } catch { /* pointer capture is optional */ }
    handle.setAttribute('data-dragging', '1')
    root.setAttribute('data-dsh-cw-resizing', '1')
    updateAria()
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.pointerId) return
    const { viewport, explorer } = bounds()
    // Dragging left grows the right-hand Agent column.
    const raw = drag.startWidth - (event.clientX - drag.startX)
    drag.moved = true
    saved = clampAgentWidth(raw, viewport, explorer)
    applyWidth(saved)
  }

  const finishDrag = (): void => {
    if (!drag) return
    const { pointerId } = drag
    drag = null
    try { handle.releasePointerCapture(pointerId) } catch { /* already released */ }
    handle.removeAttribute('data-dragging')
    root.removeAttribute('data-dsh-cw-resizing')
    window.requestAnimationFrame(updateAria)
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.pointerId) return
    // A plain click (no pointer movement) must not freeze the responsive
    // default into a persisted pixel width.
    if (drag.moved) writeStoredAgentWidth(saved)
    finishDrag()
  }

  const onDoubleClick = (): void => {
    saved = null
    writeStoredAgentWidth(null)
    applyWidth(null)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return
    event.preventDefault()
    if (event.key === 'Home') {
      saved = null
      writeStoredAgentWidth(null)
      applyWidth(null)
      return
    }
    const { viewport, explorer } = bounds()
    const step = event.shiftKey ? 40 : 16
    const next = currentWidth() + (event.key === 'ArrowLeft' ? step : -step)
    saved = clampAgentWidth(next, viewport, explorer)
    applyWidth(saved)
    writeStoredAgentWidth(saved)
  }

  handle.addEventListener('pointerdown', onPointerDown)
  handle.addEventListener('dblclick', onDoubleClick)
  handle.addEventListener('keydown', onKeyDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('resize', reapply)

  return () => {
    window.clearInterval(findTimer)
    explorerObserver?.disconnect()
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('resize', reapply)
    handle.removeEventListener('pointerdown', onPointerDown)
    handle.removeEventListener('dblclick', onDoubleClick)
    handle.removeEventListener('keydown', onKeyDown)
    root.removeAttribute('data-dsh-cw-resizing')
    root.style.removeProperty('--dsh-cw-agent-width')
    handle.remove()
  }
}

/** Minimal panel-info view needed to read DSH's active root main panel. */
export interface WorkbenchPanelInfo {
  getSnapshot?: () => { activePanelId?: string | null } | null | undefined
  subscribe?: (listener: () => void) => unknown
}

/** Minimal document view needed for the `data-global-panel` fallback. */
export interface WorkbenchPanelMarkerRoot {
  querySelector?: (selector: string) => unknown
}

/**
 * Whether DSH is showing a root-scoped global main panel instead of the
 * Conversation (the Plugins page, for example).
 *
 * The workbench skin squeezes the official main slot into the Agent column and
 * hides the official navigation sidebar — that only makes sense while the
 * Conversation owns the main slot. Global panels need the stock layout: their
 * own full-width page plus the sidebar as the way back. DSH's layout service
 * exposes the selected panel through `panelInfo`; the `data-global-panel`
 * marker on the active main panel is the DOM fallback when the service is not
 * available yet.
 * @author ddj 2026年12月29号
 * @param panelInfo Layout panelInfo source (omit to use the DOM marker).
 * @param root Document-like object carrying the marker (tests can inject one).
 * @returns True while a global main panel is selected.
 */
export function hasGlobalMainPanel(
  panelInfo?: WorkbenchPanelInfo | null,
  root?: WorkbenchPanelMarkerRoot,
): boolean {
  try {
    const snapshot = panelInfo?.getSnapshot?.()
    if (snapshot && typeof snapshot === 'object' && 'activePanelId' in snapshot) {
      return snapshot.activePanelId !== null && snapshot.activePanelId !== undefined
    }
  } catch {
    // Fall through to the DOM marker when panelInfo cannot be read.
  }
  const doc = root ?? (typeof document === 'undefined' ? undefined : document as unknown as WorkbenchPanelMarkerRoot)
  if (!doc || typeof doc.querySelector !== 'function') return false
  return Boolean(doc.querySelector('[data-global-panel]'))
}

/**
 * Activate the workbench marker, shortcuts and Agent resize handle.
 * Theme is intentionally NOT touched: the workbench follows DSH's active theme
 * (light/dark/system), and the theme toggle in the Agent header is the user's
 * preference entry point.
 *
 * The marker is suspended while a root-scoped global main panel (Plugins,
 * etc.) is active so the official sidebar and full-width panel return; the
 * watcher restores the workbench as soon as the Conversation is selected again.
 * @param ctx Client root context.
 */
export function installWorkbench(ctx: any): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  ctx.effect(() => {
    let layout: { panelInfo?: WorkbenchPanelInfo } | undefined
    try {
      layout = ctx?.get?.('layout')
    } catch {
      layout = undefined
    }
    const panelInfo = layout?.panelInfo
    const applySkin = (): void => {
      if (hasGlobalMainPanel(panelInfo)) root.removeAttribute(WORKBENCH_ATTR)
      else root.setAttribute(WORKBENCH_ATTR, '1')
    }
    applySkin()
    let disposePanelWatch: (() => void) | undefined
    if (panelInfo && typeof panelInfo.subscribe === 'function') {
      const off = panelInfo.subscribe(applySkin)
      if (typeof off === 'function') disposePanelWatch = off as () => void
    } else if (typeof MutationObserver !== 'undefined') {
      try {
        const observer = new MutationObserver(applySkin)
        observer.observe(document.body ?? document.documentElement, {
          attributes: true,
          attributeFilter: ['data-global-panel'],
          childList: true,
          subtree: true,
        })
        disposePanelWatch = () => observer.disconnect()
      } catch {
        // 非真实 DOM 环境（单元测试）没有可观察节点：退回单次 DOM 判定。
      }
    }
    const offShortcuts = installWorkbenchShortcuts()
    const offResize = installAgentResize()
    return () => {
      if (typeof disposePanelWatch === 'function') disposePanelWatch()
      root.removeAttribute(WORKBENCH_ATTR)
      offShortcuts()
      offResize()
    }
  }, 'cursor-like: workbench layout')
}
