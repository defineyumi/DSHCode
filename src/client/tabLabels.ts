/**
 * dsh-vscode-mode client — 同名页签的路径消歧标签（纯函数，可单测）。
 *
 * 对齐 VS Code / Cursor 的默认页签标签：只有多个打开页签同名时，才在文件名后附加
 * 能区分它们的目录片段。优先用相对工作区 cwd 的目录；从最近的一级父目录开始，
 * 发生冲突时逐级向前扩展，取最短唯一后缀（例如 a/index.ts 与 b/index.ts 显示
 * 「index.ts a / index.ts b」；a/foo/x.ts 与 b/foo/x.ts 则显示「x.ts a/foo」「x.ts b/foo」）。
 * 工作区根下的同名文件没有目录可显示，不附加标签；工作区外或相对路径按自身目录处理。
 */
import { baseNameOf } from '../shared/fsNames.js'

/**
 * 目录计算用路径归一：反斜杠转 '/'，去末尾斜杠。
 * @param raw 原始路径
 * @returns 归一后的路径（保留根）
 */
function normForTab(raw: unknown): string {
  const text = String(raw ?? '').trim().replace(/\\/g, '/')
  const stripped = text.replace(/\/+$/, '')
  return stripped || (text.startsWith('/') ? '/' : '')
}

/**
 * 是否绝对路径（POSIX 根或 Windows 盘符）。
 * @param path 归一后的路径
 * @returns 是否绝对路径
 */
function isAbsoluteForTab(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:\//.test(path)
}

/**
 * 某个页签用于消歧的目录片段：工作区内取相对 cwd 的目录，否则取自身目录。
 * @param path 页签路径（绝对或工作区相对）
 * @param root 归一后的工作区 cwd（缺省为空串）
 * @returns 目录片段列表（由根到叶）
 */
function hintSegmentsOf(path: string, root: string): string[] {
  const p = normForTab(path)
  let dir = ''
  if (!isAbsoluteForTab(p)) {
    const at = p.lastIndexOf('/')
    dir = at > 0 ? p.slice(0, at) : ''
  } else if (root && (p === root || p.startsWith(root + '/'))) {
    const rel = p.slice(root.length + 1)
    const at = rel.lastIndexOf('/')
    dir = at > 0 ? rel.slice(0, at) : ''
  } else {
    const at = p.lastIndexOf('/')
    dir = at > 0 ? p.slice(0, at) : ''
  }
  return dir.split('/').filter(Boolean)
}

/**
 * 取目录片段的末尾 length 段。
 * @param segments 目录片段列表
 * @param length 取末尾几段
 * @returns 以 '/' 连接的标签（length 为 0 或越界保护返回空串）
 */
function suffixOf(segments: string[], length: number): string {
  return length <= 0 ? '' : segments.slice(-length).join('/')
}

/**
 * 完整目录字符串（极少数混合路径冲突时的兜底，保证仍可区分）。
 * @param path 页签路径
 * @returns 归一后的完整目录
 */
function fullDirOf(path: string): string {
  const p = normForTab(path)
  const at = p.lastIndexOf('/')
  return at <= 0 ? (p.startsWith('/') ? '/' : '') : p.slice(0, at)
}

/**
 * 计算同名页签的附加目录标签。
 * @param paths 当前所有打开的文件页签路径（可包含重复项）
 * @param cwd 当前工作区目录（可空）
 * @returns 路径 → 附加目录标签；仅包含同名（基名重复）的页签。值为空串表示无目录可显示
 */
export function tabPathHints(paths: readonly string[], cwd?: string | null): Record<string, string> {
  const unique = Array.from(new Set(
    (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && p.trim() !== ''),
  ))
  const root = cwd ? normForTab(cwd) : ''
  const groups = new Map<string, string[]>()
  for (const path of unique) {
    const name = baseNameOf(path)
    if (!name) continue
    const list = groups.get(name)
    if (list) list.push(path)
    else groups.set(name, [path])
  }
  const out: Record<string, string> = {}
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const entries = list.map((path) => ({ path, segments: hintSegmentsOf(path, root) }))
    // 每个同名文件从最近一级父目录开始；发生冲突的条目逐级向前扩展。
    const lengths = new Map(entries.map((entry) => [entry.path, entry.segments.length ? 1 : 0]))
    for (let guard = 0; guard < 64; guard += 1) {
      const buckets = new Map<string, typeof entries>()
      for (const entry of entries) {
        const hint = suffixOf(entry.segments, lengths.get(entry.path) ?? 0)
        const bucket = buckets.get(hint)
        if (bucket) bucket.push(entry)
        else buckets.set(hint, [entry])
      }
      let grew = false
      for (const bucket of buckets.values()) {
        if (bucket.length < 2) continue
        for (const entry of bucket) {
          const length = lengths.get(entry.path) ?? 0
          if (length < entry.segments.length) {
            lengths.set(entry.path, length + 1)
            grew = true
          }
        }
      }
      if (!grew) break
    }
    const resolved = new Map<string, string>(entries.map((entry) => [
      entry.path,
      suffixOf(entry.segments, lengths.get(entry.path) ?? 0),
    ]))
    // 兜底：同一标签仍对应多个不同路径（罕见混合表示）时退回完整目录。
    const byHint = new Map<string, string[]>()
    for (const [path, hint] of resolved) {
      const bucket = byHint.get(hint)
      if (bucket) bucket.push(path)
      else byHint.set(hint, [path])
    }
    for (const bucket of byHint.values()) {
      if (bucket.length < 2) continue
      for (const path of bucket) resolved.set(path, fullDirOf(path))
    }
    for (const [path, hint] of resolved) out[path] = hint
  }
  return out
}
