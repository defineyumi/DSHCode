/**
 * Shared diff-line appearance settings and palette math.
 *
 * Stored in the plugin Config (all fields volatile) and consumed by both the
 * Host schema defaults and the browser's Monaco/DeepSeek Harness Code inline diff views.
 * No DOM or Monaco dependencies here so the pure helpers stay unit-testable.
 */

/** Theme scheme a palette entry is computed for. */
export type DiffThemeScheme = 'light' | 'dark'

/** User-tunable line colors / contrast / opacity for both schemes. */
export interface DiffAppearanceSettings {
  diffAddedLight: string
  diffRemovedLight: string
  diffOpacityLight: number
  diffContrastLight: number
  diffAddedDark: string
  diffRemovedDark: string
  diffOpacityDark: number
  diffContrastDark: number
}

/** Valid range for the background alpha percentage. */
export const DIFF_OPACITY_MIN = 0
export const DIFF_OPACITY_MAX = 100
/** Valid range for the background-vs-editor contrast percentage. */
export const DIFF_CONTRAST_MIN = 50
export const DIFF_CONTRAST_MAX = 200
/** Text-marker alpha at 100% line opacity (kept below the line fill). */
export const DIFF_TEXT_ALPHA = 0.65

/** Defaults reproduce the palette shipped before these controls existed. */
export const DIFF_APPEARANCE_DEFAULTS: Readonly<DiffAppearanceSettings> = Object.freeze({
  diffAddedLight: '#d2efd7',
  diffRemovedLight: '#f9d1cb',
  diffOpacityLight: 100,
  diffContrastLight: 100,
  diffAddedDark: '#1f5236',
  diffRemovedDark: '#5c2c2c',
  diffOpacityDark: 100,
  diffContrastDark: 100,
})

/** Normalized, render-ready colors for one scheme (CSS / Monaco color strings). */
export interface DiffPalette {
  addedLine: string
  removedLine: string
  addedText: string
  removedText: string
}

interface Rgb { r: number; g: number; b: number }
interface Hsl { h: number; s: number; l: number }

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Normalize a #rgb/#rrggbb color; unsupported values fall back. */
function normalizeColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const raw = value.trim()
  if (/^#[0-9a-f]{6}$/i.test(raw)) return raw.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    return ('#' + raw.slice(1).split('').map((char) => char + char).join('')).toLowerCase()
  }
  return fallback
}

/** Normalize a percentage/number field into an integer inside [min, max]. */
function normalizeNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : Number.NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.round(clamp(parsed, min, max))
}

/**
 * Normalize arbitrary Config values into complete, usable settings.
 * @param input raw settings object (may be missing fields)
 * @returns every field filled and clamped
 */
export function normalizeDiffAppearance(input: unknown): DiffAppearanceSettings {
  const source = input !== null && typeof input === 'object'
    ? input as Record<string, unknown>
    : {}
  const defaults = DIFF_APPEARANCE_DEFAULTS
  return {
    diffAddedLight: normalizeColor(source.diffAddedLight, defaults.diffAddedLight),
    diffRemovedLight: normalizeColor(source.diffRemovedLight, defaults.diffRemovedLight),
    diffOpacityLight: normalizeNumber(source.diffOpacityLight, defaults.diffOpacityLight, DIFF_OPACITY_MIN, DIFF_OPACITY_MAX),
    diffContrastLight: normalizeNumber(source.diffContrastLight, defaults.diffContrastLight, DIFF_CONTRAST_MIN, DIFF_CONTRAST_MAX),
    diffAddedDark: normalizeColor(source.diffAddedDark, defaults.diffAddedDark),
    diffRemovedDark: normalizeColor(source.diffRemovedDark, defaults.diffRemovedDark),
    diffOpacityDark: normalizeNumber(source.diffOpacityDark, defaults.diffOpacityDark, DIFF_OPACITY_MIN, DIFF_OPACITY_MAX),
    diffContrastDark: normalizeNumber(source.diffContrastDark, defaults.diffContrastDark, DIFF_CONTRAST_MIN, DIFF_CONTRAST_MAX),
  }
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '')
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  }
}

function rgbToHex(rgb: Rgb): string {
  const part = (value: number): string => Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
  return '#' + part(rgb.r) + part(rgb.g) + part(rgb.b)
}

function withAlpha(rgb: Rgb, alpha: number): string {
  const byte = Math.round(clamp(alpha, 0, 1) * 255).toString(16).padStart(2, '0')
  return rgbToHex(rgb) + byte
}

function rgbToHsl(rgb: Rgb): Hsl {
  const r = rgb.r / 255
  const g = rgb.g / 255
  const b = rgb.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: l * 100 }
  const delta = max - min
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let h: number
  switch (max) {
    case r: h = (g - b) / delta + (g < b ? 6 : 0); break
    case g: h = (b - r) / delta + 2; break
    default: h = (r - g) / delta + 4; break
  }
  return { h: h * 60, s: s * 100, l: l * 100 }
}

function hslToRgb(hsl: Hsl): Rgb {
  const h = ((hsl.h % 360) + 360) % 360 / 360
  const s = clamp(hsl.s, 0, 100) / 100
  const l = clamp(hsl.l, 0, 100) / 100
  if (s === 0) {
    const value = l * 255
    return { r: value, g: value, b: value }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const channel = (t: number): number => {
    let offset = t
    if (offset < 0) offset += 1
    if (offset > 1) offset -= 1
    if (offset < 1 / 6) return p + (q - p) * 6 * offset
    if (offset < 1 / 2) return q
    if (offset < 2 / 3) return p + (q - p) * (2 / 3 - offset) * 6
    return p
  }
  return {
    r: channel(h + 1 / 3) * 255,
    g: channel(h) * 255,
    b: channel(h - 1 / 3) * 255,
  }
}

interface BuiltColors { line: string; text: string }

/**
 * Compute the line fill and text highlight for one base color.
 * `contrast` scales the lightness away from the editor background (100% = the
 * chosen color as-is); `opacity` is the line fill's alpha.
 */
function paletteColor(baseHex: string, opacityPercent: number, contrastPercent: number, dark: boolean): BuiltColors {
  const base = hexToRgb(baseHex)
  const hsl = rgbToHsl(base)
  const backgroundLightness = dark ? 12 : 100
  const factor = contrastPercent / 100
  const adjustedLightness = clamp(
    backgroundLightness + (hsl.l - backgroundLightness) * factor,
    0,
    100,
  )
  // Keep default contrast exactly byte-identical to the configured color.
  const lineRgb = contrastPercent === 100 ? base : hslToRgb({ h: hsl.h, s: hsl.s, l: adjustedLightness })
  const textShift = dark ? 18 : 20
  const textLightness = clamp(adjustedLightness + (dark ? textShift : -textShift), 0, 100)
  const textRgb = hslToRgb({ h: hsl.h, s: hsl.s, l: textLightness })
  const lineAlpha = clamp(opacityPercent / 100, 0, 1)
  return {
    line: withAlpha(lineRgb, lineAlpha),
    text: withAlpha(textRgb, lineAlpha * DIFF_TEXT_ALPHA),
  }
}

/**
 * Build the effective palette for one scheme.
 * @param settings raw or normalized appearance settings
 * @param scheme light or dark
 * @returns line/text colors in #rrggbbaa form
 */
export function diffPaletteOf(settings: unknown, scheme: DiffThemeScheme): DiffPalette {
  const normalized = normalizeDiffAppearance(settings)
  const dark = scheme === 'dark'
  const added = paletteColor(
    dark ? normalized.diffAddedDark : normalized.diffAddedLight,
    dark ? normalized.diffOpacityDark : normalized.diffOpacityLight,
    dark ? normalized.diffContrastDark : normalized.diffContrastLight,
    dark,
  )
  const removed = paletteColor(
    dark ? normalized.diffRemovedDark : normalized.diffRemovedLight,
    dark ? normalized.diffOpacityDark : normalized.diffOpacityLight,
    dark ? normalized.diffContrastDark : normalized.diffContrastLight,
    dark,
  )
  return {
    addedLine: added.line,
    removedLine: removed.line,
    addedText: added.text,
    removedText: removed.text,
  }
}

/**
 * Monaco theme color keys for the diff editor / inline diff viewer.
 * @param settings raw or normalized appearance settings
 * @param scheme light or dark
 * @returns color-key map merged into the active Monaco theme
 */
export function diffThemeColorsOf(settings: unknown, scheme: DiffThemeScheme): Record<string, string> {
  const palette = diffPaletteOf(settings, scheme)
  return {
    'diffEditor.insertedLineBackground': palette.addedLine,
    'diffEditor.removedLineBackground': palette.removedLine,
    'diffEditor.insertedTextBackground': palette.addedText,
    'diffEditor.removedTextBackground': palette.removedText,
    'diffEditorGutter.insertedLineBackground': palette.addedLine,
    'diffEditorGutter.removedLineBackground': palette.removedLine,
  }
}
