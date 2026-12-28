/** File explorer fixed-height row model. @author ddj 2026年10月22号 */
import type { TreeEntry } from '../../../shared/rpc.js'

/** Fixed geometry shared with file and loading row CSS. */
export const TREE_ROW_HEIGHT = 24

export interface TreeRow {
  key: string
  depth: number
  e?: TreeEntry
  isDir?: boolean
  isOpen?: boolean
  text?: string
  /** 工作区根目录行（多根模式下由本插件合成，不属于任何目录列表）。 */
  root?: boolean
}

export interface TreeViewport {
  top: number
  height: number
}

/**
 * @public @author ddj 2026年10月22号
 * @description Preserve the first visible path when rows above it expand or collapse.
 * @param previous Previous complete model.
 * @param rows New complete model.
 * @param top Previous scroll offset.
 * @returns Anchored offset, or original offset for subsequent clamping if path disappeared.
 */
export function treeAnchorTop(previous: TreeRow[], rows: TreeRow[], top: number): number {
  const index = Math.floor(Math.max(0, top) / TREE_ROW_HEIGHT)
  const anchor = previous[index]?.key
  if (!anchor) return top
  const nextIndex = rows.findIndex((row) => row.key === anchor)
  if (nextIndex < 0) return top
  return nextIndex * TREE_ROW_HEIGHT + top % TREE_ROW_HEIGHT
}

/**
 * @public @author ddj 2026年10月22号
 * @description Flatten all expanded entries in their supplied order, including metadata files.
 * @param entriesOf Directory snapshot lookup; null means unavailable.
 * @param expanded Current directory expansion flags.
 * @param loading Current loading flags.
 * @param errors Per-directory load failure texts (shown inline under an expanded directory).
 * @returns Complete row model, independent of viewport mounting.
 */
export function flattenTree(entriesOf: (rel: string) => TreeEntry[] | null,
  expanded: Record<string, boolean>, loading: Record<string, boolean>,
  errors?: Record<string, string>): TreeRow[] {
  const rows: TreeRow[] = []
  const pending: { rel: string; depth: number; entry?: TreeEntry }[] = [{ rel: '', depth: 0 }]
  while (pending.length) {
    const current = pending.pop()!
    const entry = current.entry
    if (entry) {
      const isDir = entry.type === 'directory'
      const isOpen = expanded[entry.path] === true
      rows.push({ key: entry.path, e: entry, depth: current.depth, isDir, isOpen })
      if (isDir && isOpen) pending.push({ rel: entry.path, depth: current.depth + 1 })
      continue
    }

    const entries = entriesOf(current.rel)
    if (!entries) {
      const failure = errors?.[current.rel]
      rows.push({ key: current.rel + ':loading', depth: current.depth,
        text: loading[current.rel] ? '加载中…' : (failure || '无法加载') })
      continue
    }
    // Stack reverses insertion order; push backwards to preserve host sorting.
    for (let index = entries.length - 1; index >= 0; index--) {
      pending.push({ rel: current.rel, depth: current.depth, entry: entries[index] })
    }
  }
  return rows
}

/** 多根工作区的根描述（path 是树的绝对路径键）。 */
export interface WorkspaceTreeRoot {
  path: string
  name: string
}

/**
 * 展开多根工作区树：单根时直接展示根目录子项（VS Code 风格，不显示根行）；
 * 多根时为每个根合成可折叠的根行（默认展开），根内条目用绝对路径作 key。
 * 嵌套在其他根内的根目录只作为自己的根行出现，避免同一路径重复出现。
 * @param roots 工作区根
 * @param entriesOf 绝对目录路径 → 条目（null 表示未加载/失败）
 * @param expanded 展开标记；多根根行缺省视为展开（仅 false 折叠）
 * @param loading 加载中标记
 * @param errors 列取失败文案（按绝对目录路径）
 * @returns 扁平树行
 */
export function flattenWorkspaceTree(
  roots: readonly WorkspaceTreeRoot[],
  entriesOf: (dir: string) => TreeEntry[] | null,
  expanded: Record<string, boolean>,
  loading: Record<string, boolean>,
  errors?: Record<string, string>,
): TreeRow[] {
  const rows: TreeRow[] = []
  const list = Array.isArray(roots) ? roots : []
  if (!list.length) return rows
  const rootSet = new Set(list.map((root) => root.path))

  /** @param dir 绝对目录 @param depth 子项深度 @returns 该目录的占位错误行文本 */
  function placeholderOf(dir: string, depth: number): TreeRow {
    const failure = errors?.[dir]
    return {
      key: dir + ':loading',
      depth,
      text: loading[dir] ? '加载中…' : (failure || '无法加载'),
    }
  }

  /** @param dir 绝对目录 @param depth 子项深度 @param skipRoots 是否跳过嵌套工作区根 */
  function appendChildren(dir: string, depth: number, skipRoots: boolean): void {
    const entries = entriesOf(dir)
    if (!entries) {
      rows.push(placeholderOf(dir, depth))
      return
    }
    for (const entry of entries) {
      if (skipRoots && rootSet.has(entry.path)) continue
      const isDir = entry.type === 'directory'
      const isOpen = isDir && expanded[entry.path] === true
      rows.push({
        key: entry.path,
        depth,
        e: entry,
        isDir,
        isOpen,
      })
      if (isOpen) appendChildren(entry.path, depth + 1, skipRoots)
    }
  }

  if (list.length === 1) {
    appendChildren(list[0].path, 0, true)
    return rows
  }

  for (const root of list) {
    const open = expanded[root.path] !== false
    rows.push({
      key: root.path,
      depth: 0,
      e: { name: root.name, path: root.path, type: 'directory' },
      isDir: true,
      isOpen: open,
      root: true,
    })
    if (open) appendChildren(root.path, 1, true)
  }
  return rows
}

/**
 * @public @author ddj 2026年10月22号
 * @description Clamp scroll state before reusing the existing fixed-height range calculation.
 * @param count Complete row count.
 * @param viewport Latest scroll position and measured viewport height.
 * @returns Clamped scroll offset and overscanned exclusive row range.
 */
export function treeWindow(count: number, viewport: TreeViewport) {
  const height = Math.max(0, viewport.height)
  const top = Math.min(Math.max(0, viewport.top), Math.max(0, count * TREE_ROW_HEIGHT - height))
  const overscan = 8
  const start = Math.max(0, Math.floor(top / TREE_ROW_HEIGHT) - overscan)
  const end = Math.min(count, Math.ceil((top + height) / TREE_ROW_HEIGHT) + overscan)
  return { top, start, end }
}

/**
 * @public @author ddj 2026年10月22号
 * @description Locate an unmounted row using model indices, without querying row DOM.
 * @param rows Complete flattened model.
 * @param path Requested relative file path.
 * @param viewport Current viewport geometry.
 * @returns New scroll offset, or null while ancestors/viewport are unavailable.
 */
export function treeRevealTop(rows: TreeRow[], path: string, viewport: TreeViewport): number | null {
  if (viewport.height <= 0) return null
  const index = rows.findIndex((row) => row.e?.path === path)
  if (index < 0) return null
  const current = treeWindow(rows.length, viewport).top
  const rowTop = index * TREE_ROW_HEIGHT
  if (rowTop >= current && rowTop + TREE_ROW_HEIGHT <= current + viewport.height) return current
  return treeWindow(rows.length, { top: rowTop - (viewport.height - TREE_ROW_HEIGHT) / 2,
    height: viewport.height }).top
}
