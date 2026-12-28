/**
 * 窗口标题固定：DSH 切换会话时会改写 document.title（「会话名 — DeepSeek Harness」），
 * DeepSeek Harness Code 必须始终把它压回 FIXED_WINDOW_TITLE（桌面 App 窗口标题栏只显示产品名）。
 * @author ddj 2026年12月28号
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FIXED_WINDOW_TITLE, installFixedWindowTitle } from '../src/client/windowTitle.js'

const scope = globalThis as Record<string, unknown>
const savedDocument = scope.document
const savedObserver = scope.MutationObserver

class FakeMutationObserver {
  callback: (records: unknown[], observer: FakeMutationObserver) => void
  disconnected = false
  targets: unknown[] = []
  constructor(callback: (records: unknown[], observer: FakeMutationObserver) => void) {
    this.callback = callback
    created.push(this)
  }
  observe(target: unknown): void { this.targets.push(target) }
  disconnect(): void { this.disconnected = true }
  trigger(): void { if (!this.disconnected) this.callback([], this) }
}

let created: FakeMutationObserver[] = []
let titleValue = ''
const fakeTitleEl = { name: 'title' }
const fakeHead = { name: 'head' }
const fakeDocument = {
  get title(): string { return titleValue },
  set title(value: string) { titleValue = value },
  querySelector: (selector: string) => (selector === 'title' ? fakeTitleEl : null),
  head: fakeHead,
  documentElement: { name: 'html' },
}

beforeEach(() => {
  created = []
  titleValue = '旧会话 — DeepSeek Harness'
  scope.document = fakeDocument
  scope.MutationObserver = FakeMutationObserver
})

afterEach(() => {
  if (savedDocument === undefined) delete scope.document
  else scope.document = savedDocument
  if (savedObserver === undefined) delete scope.MutationObserver
  else scope.MutationObserver = savedObserver
})

describe('installFixedWindowTitle', () => {
  it('安装时立即固定标题，DSH 后续改写会被压回', () => {
    const dispose = installFixedWindowTitle()
    expect(fakeDocument.title).toBe(FIXED_WINDOW_TITLE)
    titleValue = '切换后的会话 — DeepSeek Harness'
    for (const observer of created) observer.trigger()
    expect(fakeDocument.title).toBe(FIXED_WINDOW_TITLE)
    dispose()
  })

  it('注销后停止接管，不再覆盖 DSH 的标题', () => {
    const dispose = installFixedWindowTitle()
    dispose()
    titleValue = '切换后的会话 — DeepSeek Harness'
    for (const observer of created) observer.trigger()
    expect(fakeDocument.title).toBe('切换后的会话 — DeepSeek Harness')
  })
})
