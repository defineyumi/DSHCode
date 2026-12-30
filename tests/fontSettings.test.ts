/**
 * DSHCode 字号设置（client/fontSettings.ts）单测。
 * 覆盖归一化边界、localStorage 读写（跟随官方=删除覆盖）、CSS 变量应用与变更广播。
 * 作者 ddj 2026年12月30号
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CODE_FONT_SIZE_KEY,
  FONT_CHANGE_EVENT,
  UI_SCALE_KEY,
  applyStoredUiScale,
  applyUiScale,
  normalizeCodeFontSize,
  normalizeUiScale,
  readCodeFontSize,
  readUiScale,
  setCodeFontSize,
  setUiScale,
} from '../src/client/fontSettings.js'

class FakeStorage {
  private map = new Map<string, string>()
  get length(): number { return this.map.size }
  clear(): void { this.map.clear() }
  getItem(key: string): string | null { return this.map.has(key) ? (this.map.get(key) as string) : null }
  setItem(key: string, value: string): void { this.map.set(key, value) }
  removeItem(key: string): void { this.map.delete(key) }
  key(index: number): string | null { return Array.from(this.map.keys())[index] ?? null }
}

function fakeDocument() {
  const props: Record<string, string> = {}
  return {
    props,
    documentElement: {
      style: {
        getPropertyValue: (name: string) => props[name] ?? '',
        setProperty: (name: string, value: string) => { props[name] = value },
      },
    },
  }
}

let storage: FakeStorage
let doc: ReturnType<typeof fakeDocument>
let events: string[]

beforeEach(() => {
  storage = new FakeStorage()
  doc = fakeDocument()
  events = []
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', {
    dispatchEvent: (event: Event) => { events.push(event.type); return true },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('字号归一化', () => {
  it('界面字号缺失/非法回落 100%，夹到 80%–140%，按 5% 步进取整', () => {
    expect(normalizeUiScale(undefined)).toBe(1)
    expect(normalizeUiScale('')).toBe(1)
    expect(normalizeUiScale('abc')).toBe(1)
    expect(normalizeUiScale(0)).toBe(1)
    expect(normalizeUiScale(0.3)).toBe(0.8)
    expect(normalizeUiScale(2)).toBe(1.4)
    expect(normalizeUiScale('1.13')).toBe(1.15)
    expect(normalizeUiScale(1.124)).toBe(1.1)
  })

  it('代码字号：空/非法/自动标记为 null（跟随官方），否则取整并夹到 10–28px', () => {
    expect(normalizeCodeFontSize(undefined)).toBeNull()
    expect(normalizeCodeFontSize(null)).toBeNull()
    expect(normalizeCodeFontSize('')).toBeNull()
    expect(normalizeCodeFontSize('auto')).toBeNull()
    expect(normalizeCodeFontSize('follow')).toBeNull()
    expect(normalizeCodeFontSize('abc')).toBeNull()
    expect(normalizeCodeFontSize(0)).toBeNull()
    expect(normalizeCodeFontSize(5)).toBe(10)
    expect(normalizeCodeFontSize(50)).toBe(28)
    expect(normalizeCodeFontSize(13.6)).toBe(14)
    expect(normalizeCodeFontSize('15')).toBe(15)
  })
})

describe('字号持久化与应用', () => {
  it('界面字号写入 localStorage、设置 CSS 变量并广播变更；恢复默认时删除键', () => {
    expect(readUiScale()).toBe(1)
    expect(setUiScale(1.2)).toBe(1.2)
    expect(storage.getItem(UI_SCALE_KEY)).toBe('1.2')
    expect(doc.props['--edrv-ui-scale']).toBe('1.2')
    expect(readUiScale()).toBe(1.2)
    expect(events).toEqual([FONT_CHANGE_EVENT])

    expect(setUiScale(1)).toBe(1)
    expect(storage.getItem(UI_SCALE_KEY)).toBeNull()
    expect(doc.props['--edrv-ui-scale']).toBe('1')
  })

  it('代码字号覆盖保存为整数；跟随官方（null）删除覆盖并广播', () => {
    expect(readCodeFontSize()).toBeNull()
    expect(setCodeFontSize(15)).toBe(15)
    expect(storage.getItem(CODE_FONT_SIZE_KEY)).toBe('15')
    expect(readCodeFontSize()).toBe(15)
    expect(events).toEqual([FONT_CHANGE_EVENT])

    expect(setCodeFontSize(null)).toBeNull()
    expect(storage.getItem(CODE_FONT_SIZE_KEY)).toBeNull()
    expect(readCodeFontSize()).toBeNull()
    expect(events).toEqual([FONT_CHANGE_EVENT, FONT_CHANGE_EVENT])
  })

  it('损坏的存储值回落默认，applyStoredUiScale 应用已保存值', () => {
    storage.setItem(UI_SCALE_KEY, 'oops')
    storage.setItem(CODE_FONT_SIZE_KEY, 'auto')
    expect(readUiScale()).toBe(1)
    expect(readCodeFontSize()).toBeNull()

    storage.setItem(UI_SCALE_KEY, '1.25')
    expect(applyStoredUiScale()).toBe(1.25)
    expect(doc.props['--edrv-ui-scale']).toBe('1.25')
    expect(applyUiScale('not-a-number')).toBe(1)
  })
})
