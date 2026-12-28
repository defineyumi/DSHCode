/**
 * dsh-vscode-mode client — 多根工作区树路径工具（纯函数，可单测）。
 *
 * DSH 工作区的 environment resources 是本插件左侧文件树的根目录集合。
 * 树节点统一使用归一化的绝对路径作为 key；编辑器页签里的路径可能是相对会话
 * cwd 的形态，因此需要把「页签/差异/事件路径」解析到所属工作区根下的树路径。
 */
import {
  environmentOf,
  findSessionWorkspace,
  normalizeWorkspaceFolder,
  workspaceFolderName,
  type EnvironmentSummary,
  type WorkspaceListSnapshot,
} from './workspaceFolders.js'

/** 左侧文件树展示的一个工作区根。 */
export interface WorkspaceRoot {
  path: string
  name: string
  main?: boolean
}

/** EditorView 计算出的工作区根状态（roots 可能尚未加载完成）。 */
export interface WorkspaceRootsState {
  ready: boolean
  roots: readonly WorkspaceRoot[]
  title?: string
  workspaceId?: string
  environmentId?: string
}

/** 计算工作区根状态的输入（均来自客户端官方 store 快照）。 */
export interface WorkspaceRootsInput {
  /** 是否存在工作区文件夹管理桥（没有时退回会话 cwd 单根）。 */
  bridge: boolean
  list?: WorkspaceListSnapshot
  environments?: readonly EnvironmentSummary[]
  sessionId?: string
  /** 当前会话目录：工作区列表未就绪时的回退根。 */
  cwd?: string | null
}

/**
 * 由 DSH 工作区快照推导左侧文件树的根列表。
 *
 * - 当前会话属于某个工作区，且其默认环境已加载出目录：根 = 环境目录（首项为主目录）；
 * - 否则（无工作区、列表/环境尚未到达、环境无目录）：退回会话 cwd 单根，避免树空白；
 * - 无 bridge（旧版 DSH 或服务缺失）：始终退回 cwd 单根。
 * @param input 快照与当前会话
 * @returns 工作区根状态
 */
export function deriveWorkspaceRoots(input: WorkspaceRootsInput): WorkspaceRootsState {
  const cwd = normalizeWorkspaceFolder(input.cwd)
  const fallback = (): WorkspaceRootsState => (cwd
    ? { ready: true, roots: [{ path: cwd, name: workspaceFolderName(cwd), main: true }] }
    : { ready: false, roots: [] })
  if (!input.bridge) return fallback()
  const items = Array.isArray(input.list?.items) ? input.list.items : []
  const environments: readonly EnvironmentSummary[] = Array.isArray(input.environments) ? input.environments : []
  const workspace = findSessionWorkspace(items, input.sessionId, input.cwd, environments)
  if (!workspace) return fallback()
  const environment = environmentOf(environments, workspace)
  const resources = Array.isArray(environment?.resources) ? environment.resources : []
  const seen = new Set<string>()
  const roots: WorkspaceRoot[] = []
  for (const resource of resources) {
    if (!resource || resource.kind !== 'dir' || typeof resource.path !== 'string') continue
    const path = normalizeWorkspaceFolder(resource.path)
    if (!path || seen.has(path)) continue
    seen.add(path)
    roots.push({ path, name: workspaceFolderName(path), main: roots.length === 0 })
  }
  if (!roots.length) return fallback()
  return {
    ready: true,
    roots,
    ...(workspace.title ? { title: workspace.title } : {}),
    workspaceId: workspace.workspaceId,
    environmentId: workspace.defaultEnvironmentId,
  }
}

/**
 * 树路径归一：反斜杠转 '/'，去掉多余的尾斜杠，保留 POSIX/UNC 根与盘符；
 * 相对路径保持相对。
 * @param raw 原始路径
 * @returns 归一化路径
 */
export function normalizeTreePath(raw: unknown): string {
  let text = String(raw ?? '').trim().replace(/\\/g, '/')
  if (!text) return ''
  if (text === '/' || text === '//') return text
  const unc = text.startsWith('//')
  const drive = /^([A-Za-z]:)(?:\/|$)/.exec(text)
  let rest: string
  if (drive) rest = text.slice(2).replace(/^\/+/, '')
  else if (unc) rest = text.slice(2)
  else rest = text.replace(/^\/+/, '')
  rest = rest.replace(/\/+$/, '')
  if (drive) return drive[1] + '/' + rest
  if (unc) return '//' + rest
  if (text.startsWith('/')) return '/' + rest
  return rest
}

/**
 * 是否绝对路径（归一后判断）。
 * @param raw 原始路径
 * @returns 是否绝对路径
 */
export function isAbsoluteTreePath(raw: unknown): boolean {
  const text = normalizeTreePath(raw)
  return text.startsWith('/') || /^[A-Za-z]:\//.test(text)
}

/** @param path 归一化路径 @returns 是否 Windows 风格（盘符或 UNC） */
function windowsStyle(path: string): boolean {
  return /^[A-Za-z]:\//.test(path) || path.startsWith('//')
}

/**
 * target 在 root 内时返回 root 之后的相对片段（target === root 返回 ''）；不在 root 内返回 null。
 * @param rootPath 根目录
 * @param targetPath 目标路径
 * @returns 相对片段或 null
 */
export function treeSuffixWithinRoot(rootPath: unknown, targetPath: unknown): string | null {
  const root = normalizeTreePath(rootPath)
  const target = normalizeTreePath(targetPath)
  if (!root || !target) return null
  const insensitive = windowsStyle(root) || windowsStyle(target)
  const r = insensitive ? root.toLowerCase() : root
  const t = insensitive ? target.toLowerCase() : target
  if (t === r) return ''
  const prefix = r.endsWith('/') ? r : r + '/'
  if (!t.startsWith(prefix)) return null
  return target.slice(prefix.length)
}

/**
 * 把根路径与相对片段拼回树路径（保留根前缀）。
 * @param rootPath 根目录
 * @param suffix 相对片段
 * @returns 树路径
 */
export function canonicalTreeJoin(rootPath: unknown, suffix: unknown): string {
  const root = normalizeTreePath(rootPath)
  const rest = String(suffix ?? '').replace(/^\/+/, '').replace(/\/+$/, '')
  if (!rest) return root
  return root.endsWith('/') ? root + rest : root + '/' + rest
}

/**
 * 在根列表中找到包含该绝对路径的工作区根（重叠时取最具体的一层）。
 * @param roots 工作区根
 * @param absolutePath 绝对路径
 * @returns 匹配的根；无则 undefined
 */
function matchingRoot(roots: readonly WorkspaceRoot[], absolutePath: string): WorkspaceRoot | undefined {
  let best: WorkspaceRoot | undefined
  let bestLength = -1
  for (const root of roots ?? []) {
    const suffix = treeSuffixWithinRoot(root.path, absolutePath)
    if (suffix === null) continue
    const length = normalizeTreePath(root.path).length
    if (length > bestLength) {
      best = root
      bestLength = length
    }
  }
  return best
}

/**
 * 把编辑器/事件路径解析为树路径（绝对且位于某个工作区根内）；否则 null。
 * 相对路径按会话 cwd 拼接；重叠根取最具体根的规范前缀。
 * @param path 原始路径（相对 cwd 或绝对）
 * @param cwd 当前会话目录
 * @param roots 工作区根列表
 * @returns 树路径或 null
 */
export function resolveTreePath(
  path: string | null | undefined,
  cwd: string | null | undefined,
  roots: readonly WorkspaceRoot[] | null | undefined,
): string | null {
  const raw = String(path ?? '').trim()
  if (!raw) return null
  let absolute = normalizeTreePath(raw)
  if (!absolute) return null
  if (absolute.split('/').includes('..')) return null
  if (!isAbsoluteTreePath(raw)) {
    const base = normalizeTreePath(cwd)
    if (!base) return null
    absolute = normalizeTreePath(base.endsWith('/') ? base + '/' + absolute : base + '/' + absolute)
  }
  if (absolute.split('/').includes('..')) return null
  const root = matchingRoot(roots ?? [], absolute)
  if (!root) return null
  const suffix = treeSuffixWithinRoot(root.path, absolute)
  return suffix === null ? null : canonicalTreeJoin(root.path, suffix)
}

/**
 * 取绝对树路径所属的工作区根。
 * @param roots 工作区根
 * @param path 树路径
 * @returns 根；不在任何根内返回 undefined
 */
export function workspaceRootOfTreePath(
  roots: readonly WorkspaceRoot[] | null | undefined,
  path: string | null | undefined,
): WorkspaceRoot | undefined {
  return matchingRoot(roots ?? [], normalizeTreePath(path))
}

/**
 * 树路径的祖先目录（包含工作区根自身，不含目标本身）。
 * 例：根 /r、文件 /r/a/b.ts → ['/r', '/r/a']。
 * @param path 绝对树路径
 * @param roots 工作区根
 * @returns 祖先目录（从根到父目录）
 */
export function treeAncestorsOf(path: string | null | undefined, roots: readonly WorkspaceRoot[] | null | undefined): string[] {
  const absolute = normalizeTreePath(path)
  if (!absolute) return []
  const root = matchingRoot(roots ?? [], absolute)
  if (!root) return []
  const suffix = treeSuffixWithinRoot(root.path, absolute)
  if (!suffix) return []
  const segments = suffix.split('/').filter(Boolean)
  const out: string[] = [normalizeTreePath(root.path)]
  let current = normalizeTreePath(root.path)
  for (let i = 0; i < segments.length - 1; i += 1) {
    current = canonicalTreeJoin(current, segments[i])
    out.push(current)
  }
  return out
}
