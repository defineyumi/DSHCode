/**
 * Client-side active diff appearance. The settings page edits the Host Config;
 * the sync subscriber there feeds this store, and theme/diff renderers read the
 * active palette from here. No DOM/Monaco dependency, so tests can reset it.
 */
import { diffPaletteOf, diffThemeColorsOf, normalizeDiffAppearance } from '../shared/diffAppearance.js'
import type { DiffAppearanceSettings, DiffPalette, DiffThemeScheme } from '../shared/diffAppearance.js'

let active: DiffAppearanceSettings = normalizeDiffAppearance(undefined)

/**
 * Read the palette currently applied to Monaco / inline diffs.
 * @returns normalized settings
 */
export function getActiveDiffAppearance(): DiffAppearanceSettings {
  return active
}

/**
 * Apply raw settings to the active palette.
 * @param value raw Config value (or a complete settings object)
 * @returns whether the normalized settings changed
 */
export function setActiveDiffAppearance(value: unknown): boolean {
  const next = normalizeDiffAppearance(value)
  const changed = JSON.stringify(next) !== JSON.stringify(active)
  if (changed) active = next
  return changed
}

/**
 * Effective palette for one scheme from the active settings.
 * @param scheme light or dark
 * @returns line and text colors
 */
export function activeDiffPalette(scheme: DiffThemeScheme): DiffPalette {
  return diffPaletteOf(active, scheme)
}

/**
 * Monaco diff color keys for one scheme from the active settings.
 * @param scheme light or dark
 * @returns color-key map
 */
export function activeDiffThemeColors(scheme: DiffThemeScheme): Record<string, string> {
  return diffThemeColorsOf(active, scheme)
}
