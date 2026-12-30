/**
 * 会话作用域高频通知去重：同一会话只在真正切换时强制刷新 edrv.lsp.status。
 * 运行中的会话会持续更新会话列表，作用域订阅因此反复回调；旧实现每次回调都强制刷新，
 * 把无变化的通知放大成每秒多次 RPC。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/client/rpc.js', () => ({
  rpc: vi.fn(async (method: string) => method === 'edrv.lsp.status' ? { ok: true, servers: [] } : { ok: true }),
  dbg: vi.fn(),
}))
vi.mock('../src/client/monaco/lsp/providers.js', () => ({
  registerLspProviders: vi.fn(),
  disposeLspProviders: vi.fn(),
  hideReferencesOverlay: vi.fn(),
}))
vi.mock('../src/client/dap/hover.js', () => ({ registerDapHover: vi.fn(), disposeDapHover: vi.fn() }))
vi.mock('../src/client/dap/hoverTree.js', () => ({ installHoverTree: vi.fn(), disposeHoverTree: vi.fn() }))
vi.mock('../src/client/dap/hoverMode.js', () => ({ installHoverMode: vi.fn(), disposeHoverMode: vi.fn() }))

import { rpc } from '../src/client/rpc.js'
import { setSession } from '../src/client/monaco/lsp/index.js'

/** 本轮已发出的 LSP 状态请求数。 */
function statusCalls(): number {
  return vi.mocked(rpc).mock.calls.filter(([method]) => method === 'edrv.lsp.status').length
}

let sequence = 0

/** 每个用例使用独立会话 id，避免共享模块级 sessionId 相互影响。 */
function nextSession(): string {
  sequence += 1
  return `scope-refresh-${Date.now()}-${sequence}`
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('LSP 会话切换状态刷新', () => {
  it('同一会话的重复作用域通知不再请求状态', async () => {
    const session = nextSession()
    setSession(session)
    await Promise.resolve()
    expect(statusCalls()).toBe(1)

    vi.mocked(rpc).mockClear()
    setSession(session)
    setSession(session)
    setSession(session)
    await Promise.resolve()
    expect(statusCalls()).toBe(0)
  })

  it('真正切换会话时仍强制刷新一次', async () => {
    const first = nextSession()
    const second = nextSession()
    setSession(first)
    await Promise.resolve()
    expect(statusCalls()).toBe(1)

    vi.mocked(rpc).mockClear()
    setSession(second)
    await Promise.resolve()
    expect(statusCalls()).toBe(1)
  })
})
