/**
 * 页签右键菜单：多根工作区绝对路径的「在资源管理器视图中显示」禁用规则。
 */
import { describe, expect, it } from 'vitest'
import { buildTabMenu, type TabMenuState } from '../src/client/tabMenu.js'

/** @param path 页签路径 @param extra 覆盖项 @returns 完整菜单状态 */
function stateOf(path: string, extra: Partial<TabMenuState> = {}): TabMenuState {
  return {
    path,
    tabs: [{ path }],
    active: path,
    dirty: {},
    cwd: '/work',
    hasSession: true,
    canAddToConversation: false,
    ...extra,
  }
}

/** @param state 菜单状态 @returns reveal-in-view 条目的 disabled */
function revealDisabled(state: TabMenuState): boolean | undefined {
  return buildTabMenu(state).find((entry) => entry.id === 'reveal-in-view')?.disabled
}

describe('tab menu reveal-in-view', () => {
  it('额外根绝对路径可由调用方显式允许定位', () => {
    expect(revealDisabled(stateOf('/other/a.ts', { canRevealInView: true }))).toBe(false)
    expect(revealDisabled(stateOf('/other/a.ts', { canRevealInView: false }))).toBe(true)
    expect(revealDisabled(stateOf('/other/a.ts'))).toBe(true)
  })

  it('相对路径保留旧规则', () => {
    expect(revealDisabled(stateOf('src/a.ts'))).toBe(false)
    expect(revealDisabled(stateOf('../a.ts'))).toBe(true)
  })
})
