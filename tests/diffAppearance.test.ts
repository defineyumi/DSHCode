import { describe, expect, it } from 'vitest'
import {
  DIFF_APPEARANCE_DEFAULTS,
  diffPaletteOf,
  diffThemeColorsOf,
  normalizeDiffAppearance,
} from '../src/shared/diffAppearance.js'
import { setActiveDiffAppearance } from '../src/client/diffAppearance.js'
import { diffColorsOf } from '../src/client/monaco/theme.js'

describe('diff appearance settings', () => {
  it('normalizes missing and out-of-range values', () => {
    expect(normalizeDiffAppearance(undefined)).toEqual(DIFF_APPEARANCE_DEFAULTS)
    expect(normalizeDiffAppearance({
      diffAddedLight: '#ABC',
      diffOpacityLight: 999,
      diffContrastDark: 1,
      diffRemovedDark: 'red',
    })).toMatchObject({
      diffAddedLight: '#aabbcc',
      diffOpacityLight: 100,
      diffContrastDark: 50,
      diffRemovedDark: '#5c2c2c',
    })
    expect(normalizeDiffAppearance({ diffOpacityDark: -5, diffContrastLight: '160' })).toMatchObject({
      diffOpacityDark: 0,
      diffContrastLight: 160,
    })
  })

  it('keeps the default fills when opacity and contrast are 100', () => {
    const light = diffPaletteOf(DIFF_APPEARANCE_DEFAULTS, 'light')
    expect(light.addedLine).toBe('#d2efd7ff')
    expect(light.removedLine).toBe('#f9d1cbff')
    expect(light.addedText).toMatch(/a6$/)
    const dark = diffPaletteOf(DIFF_APPEARANCE_DEFAULTS, 'dark')
    expect(dark.addedLine).toBe('#1f5236ff')
    expect(dark.removedLine).toBe('#5c2c2cff')
  })

  it('scales opacity and contrast independently', () => {
    const base = normalizeDiffAppearance(undefined)
    const half = diffPaletteOf({ ...base, diffOpacityLight: 50 }, 'light')
    expect(half.addedLine).toBe('#d2efd780')
    expect(half.addedText).toMatch(/53$/)
    const stronger = diffPaletteOf({ ...base, diffContrastLight: 150 }, 'light')
    expect(stronger.addedLine).not.toBe('#d2efd7ff')
    expect(stronger.addedLine).toMatch(/ff$/)
  })

  it('feeds the active palette into Monaco theme keys', () => {
    const defaults = diffThemeColorsOf(DIFF_APPEARANCE_DEFAULTS, 'light')
    expect(defaults['diffEditor.insertedLineBackground']).toBe('#d2efd7ff')
    expect(defaults['diffEditorGutter.removedLineBackground']).toBe('#f9d1cbff')

    expect(setActiveDiffAppearance({ ...DIFF_APPEARANCE_DEFAULTS, diffAddedLight: '#112233' })).toBe(true)
    expect(diffColorsOf('light')['diffEditor.insertedLineBackground']).toBe('#112233ff')
    expect(setActiveDiffAppearance({ ...DIFF_APPEARANCE_DEFAULTS, diffAddedLight: '#112233' })).toBe(false)
    setActiveDiffAppearance(undefined)
    expect(diffColorsOf('light')['diffEditor.insertedLineBackground']).toBe('#d2efd7ff')
  })
})
