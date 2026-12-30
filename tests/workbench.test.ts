import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AGENT_MIN_CENTER, AGENT_MIN_WIDTH, WORKBENCH_ATTR,
  clampAgentWidth, hasGlobalMainPanel, installWorkbench, maxAgentWidth,
} from '../src/client/workbench.js'

/**
 * installWorkbench is DOM-gated. These tests run in the Node environment, so
 * they install a minimal document stub and assert the layout-marker lifecycle
 * plus the Agent-width math that the resize handle relies on. The browser-only
 * handle and shortcut wiring are validated end-to-end against a live DSH page.
 */
interface StubDocument {
  attrs: Map<string, string>
  documentElement: {
    setAttribute: (name: string, value: string) => void
    removeAttribute: (name: string) => void
  }
}

function stubDocument(): StubDocument {
  const attrs = new Map<string, string>()
  return {
    attrs,
    documentElement: {
      setAttribute: (name, value) => { attrs.set(name, value) },
      removeAttribute: (name) => { attrs.delete(name) },
    },
  }
}

const globals = globalThis as unknown as { document?: unknown }
let previousDocument: unknown
let hadDocument = false

function useDocument(doc: StubDocument): void {
  if (!hadDocument) {
    hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document')
    previousDocument = globals.document
  }
  globals.document = doc
}

afterEach(() => {
  if (hadDocument) {
    globals.document = previousDocument
    hadDocument = false
    previousDocument = undefined
  } else {
    delete globals.document
  }
})

describe('cursor-like workbench marker', () => {
  it('sets the layout marker on mount and removes it on dispose', () => {
    const doc = stubDocument()
    useDocument(doc)
    let cleanup: (() => void) | undefined
    const ctx = {
      effect: (fn: () => (() => void)) => { cleanup = fn() },
      get: () => undefined,
    }
    installWorkbench(ctx)
    expect(doc.attrs.get(WORKBENCH_ATTR)).toBe('1')
    expect(typeof cleanup).toBe('function')
    cleanup?.()
    expect(doc.attrs.has(WORKBENCH_ATTR)).toBe(false)
  })

  it('follows DSH themes instead of forcing a dark preference', () => {
    const doc = stubDocument()
    useDocument(doc)
    const calls: string[] = []
    const ctx = {
      effect: (fn: () => (() => void)) => { fn() },
      get: () => ({
        getTheme: () => ({ preference: 'light', active: { colorScheme: 'light' } }),
        setTheme: (id: string) => { calls.push(id) },
      }),
      on: () => () => {},
    }
    installWorkbench(ctx)
    expect(calls).toEqual([])
    expect(doc.attrs.get(WORKBENCH_ATTR)).toBe('1')
  })

  it('mounts even without a theme service or a real document body', () => {
    const doc = stubDocument()
    useDocument(doc)
    const missing = {
      effect: (fn: () => (() => void)) => { fn() },
      get: () => undefined,
    }
    expect(() => installWorkbench(missing)).not.toThrow()
    expect(doc.attrs.get(WORKBENCH_ATTR)).toBe('1')
  })

  it('pauses the workbench skin on global main panels and resumes on the Conversation', () => {
    const doc = stubDocument()
    useDocument(doc)
    let activePanelId: string | null = 'plugins'
    let unsubscribed = false
    const listeners = new Set<() => void>()
    const panelInfo = {
      getSnapshot: () => ({ activePanelId }),
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => {
          unsubscribed = true
          listeners.delete(listener)
        }
      },
    }
    let cleanup: (() => void) | undefined
    installWorkbench({
      effect: (fn: () => (() => void)) => { cleanup = fn() },
      get: (service: string) => service === 'layout' ? { panelInfo } : undefined,
    })
    expect(doc.attrs.has(WORKBENCH_ATTR)).toBe(false)
    activePanelId = null
    for (const listener of [...listeners]) listener()
    expect(doc.attrs.get(WORKBENCH_ATTR)).toBe('1')
    activePanelId = 'plugins'
    for (const listener of [...listeners]) listener()
    expect(doc.attrs.has(WORKBENCH_ATTR)).toBe(false)
    cleanup?.()
    expect(unsubscribed).toBe(true)
  })

  it('falls back to the data-global-panel marker when panelInfo is unavailable', () => {
    const noMarker = { querySelector: () => null }
    const marker = { querySelector: (selector: string) => selector === '[data-global-panel]' ? {} : null }
    expect(hasGlobalMainPanel(undefined, noMarker)).toBe(false)
    expect(hasGlobalMainPanel(undefined, marker)).toBe(true)
    expect(hasGlobalMainPanel({ getSnapshot: () => ({ activePanelId: null }) }, marker)).toBe(false)
    expect(hasGlobalMainPanel({ getSnapshot: () => ({ activePanelId: 'plugins' }) }, noMarker)).toBe(true)
  })
})

describe('Agent column width math', () => {
  it('keeps a minimum editor width and lets the Agent column use the remaining room on wide viewports', () => {
    expect(maxAgentWidth(1800, 345)).toBe(1075)
    expect(maxAgentWidth(1440, 345)).toBe(715)
    expect(maxAgentWidth(1440, 50)).toBe(1010)
    expect(maxAgentWidth(2560, 300)).toBe(1880)
  })

  it('never returns less than the minimum Agent width on cramped windows', () => {
    expect(maxAgentWidth(1024, 345)).toBe(299)
    expect(maxAgentWidth(900, 345)).toBe(AGENT_MIN_WIDTH)
    expect(maxAgentWidth(600, 345)).toBe(AGENT_MIN_WIDTH)
  })

  it('clamps dragged values on both sides for the current geometry', () => {
    expect(clampAgentWidth(1000, 1800, 345)).toBe(1000)
    expect(clampAgentWidth(1200, 1800, 345)).toBe(1075)
    expect(clampAgentWidth(1000, 1440, 345)).toBe(715)
    expect(clampAgentWidth(100, 1800, 345)).toBe(AGENT_MIN_WIDTH)
    expect(clampAgentWidth(500, 1024, 345)).toBe(299)
    // A collapsed explorer frees room for the Agent column again.
    expect(clampAgentWidth(500, 1024, 50)).toBe(500)
    // Invalid persisted values fall back to the minimum instead of NaN.
    expect(clampAgentWidth(Number.NaN, 1800, 345)).toBe(AGENT_MIN_WIDTH)
  })

  it('reserves the configured minimum editor width instead of a fixed Agent cap', () => {
    expect(AGENT_MIN_CENTER).toBeGreaterThan(0)
    const viewport = 2400
    const explorer = 300
    expect(maxAgentWidth(viewport, explorer)).toBe(viewport - explorer - AGENT_MIN_CENTER)
  })
})

describe('sidebar overlay outside click', () => {
  it('closes on a deferred click instead of pointerdown, so portal menus receive the click', () => {
    const source = readFileSync(new URL('../src/client/ui/WorkbenchNav.tsx', import.meta.url), 'utf8')
    // 账号/工作区菜单是 portal，节点在 sidebar DOM 之外；在 pointerdown 阶段先关闭浮层
    // 会让随后的 click 落在被重排后的其他元素上（点击「设置」丢事件）。
    expect(source).toContain("document.addEventListener('click', onClickOutside, true)")
    expect(source).toContain('window.setTimeout(() => {')
    expect(source).not.toMatch(/addEventListener\('pointerdown',\s*onPointerDown/)
  })
})

describe('sidebar overlay under the custom desktop titlebar', () => {
  it('starts below the injected titlebar height and subtracts it from the drawer height', () => {
    const css = readFileSync(new URL('../src/client/styles/workbench.css', import.meta.url), 'utf8')
    expect(css).toContain('top: var(--dsh-desktop-titlebar-height, 0px) !important;')
    expect(css).toContain('height: calc(100vh - var(--dsh-desktop-titlebar-height, 0px)) !important;')
  })
})
