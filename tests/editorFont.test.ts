/**
 * 代码字号选择（monaco/theme.ts）单测：覆盖设置优先与跟随官方、行高折算，
 * 以及 applyEditorFontToDom 只刷新 DSHCode 编辑区内的编辑器并同时刷新登记的并排差异编辑器。
 * 作者 ddj 2026年12月30号
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyEditorFontToDom, editorFont, registerDiffEditor } from '../src/client/monaco/theme.js'

class FakeStorage {
  private map = new Map<string, string>()
  getItem(key: string): string | null { return this.map.has(key) ? (this.map.get(key) as string) : null }
  setItem(key: string, value: string): void { this.map.set(key, value) }
  removeItem(key: string): void { this.map.delete(key) }
  key(index: number): string | null { return Array.from(this.map.keys())[index] ?? null }
  get length(): number { return this.map.size }
  clear(): void { this.map.clear() }
}

let storage: FakeStorage
let official: string

beforeEach(() => {
  storage = new FakeStorage()
  official = '15px'
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', { body: {}, documentElement: {} })
  vi.stubGlobal('window', {
    getComputedStyle: () => ({ getPropertyValue: (name: string) => name === '--dsh-content-font-size' ? official : '' }),
    monaco: undefined,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('editorFont', () => {
  it('未设置覆盖时跟随官方字号并按 21/16 折算行高', () => {
    expect(editorFont()).toEqual({ fontSize: 15, lineHeight: 20 })
    official = '20px'
    expect(editorFont()).toEqual({ fontSize: 20, lineHeight: 26 })
  })

  it('设置代码字号覆盖后优先使用覆盖值', () => {
    storage.setItem('edrv.codeFontSize', '18')
    expect(editorFont()).toEqual({ fontSize: 18, lineHeight: 24 })
  })

  it('官方字号缺失/非法时回落 16px', () => {
    official = ''
    expect(editorFont()).toEqual({ fontSize: 16, lineHeight: 21 })
    official = 'not-a-size'
    expect(editorFont()).toEqual({ fontSize: 16, lineHeight: 21 })
  })
})

describe('applyEditorFontToDom', () => {
  it('只刷新工作台内的编辑器，并刷新登记的并排差异编辑器', () => {
    storage.setItem('edrv.codeFontSize', '17')
    const updated: Array<{ who: string; fontSize: number; lineHeight: number }> = []
    const inView = {
      getDomNode: () => ({ closest: (selector: string) => selector === '[data-edrv-view]' ? {} : null }),
      updateOptions: (options: { fontSize: number; lineHeight: number }) => updated.push({ who: 'main', ...options }),
    }
    const outside = {
      getDomNode: () => ({ closest: () => null }),
      updateOptions: (options: { fontSize: number; lineHeight: number }) => updated.push({ who: 'official', ...options }),
    }
    const original = { updateOptions: (options: { fontSize: number; lineHeight: number }) => updated.push({ who: 'diff-original', ...options }) }
    const modified = { updateOptions: (options: { fontSize: number; lineHeight: number }) => updated.push({ who: 'diff-modified', ...options }) }
    vi.stubGlobal('window', {
      getComputedStyle: () => ({ getPropertyValue: () => official }),
      monaco: { editor: { getEditors: () => [inView, outside] } },
    })
    const unregister = registerDiffEditor({ getOriginalEditor: () => original, getModifiedEditor: () => modified })
    expect(applyEditorFontToDom()).toBe(2)
    expect(updated).toEqual([
      { who: 'main', fontSize: 17, lineHeight: 22 },
      { who: 'diff-original', fontSize: 17, lineHeight: 22 },
      { who: 'diff-modified', fontSize: 17, lineHeight: 22 },
    ])
    unregister()
    expect(applyEditorFontToDom()).toBe(1)
  })
})
