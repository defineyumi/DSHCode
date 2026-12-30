// @ts-nocheck
/**
 * dsh-vscode-mode client — 侧边栏「文件管理」面板（懒加载目录树 + SWR 缓存）。
 * 展开目录立即渲染（dirs 内存态 → 本地条目缓存兜底），后台刷新（edrv.listDir 走
 * host 树索引，命中近乎零成本）；挂载/切会话从缓存即时恢复展开树；⟳/edrv:refresh
 * 保留旧条目强制后台重列（force）；每次用户发起加载后预取 ≤4 个子目录（排除重型
 * 目录、缓存新鲜跳过、不级联）；10s 轻量跟随已展开目录（命中索引，RPC 近零成本）。
 * 差异角标/右键菜单/展开状态持久化行为不变；行图标用官方原语（文件夹图标 + 文件类型图标）。
 * SVN 图标叠加：受控正常绿色对勾、本地修改红色感叹号；目录聚合后代状态。
 * 远端更新箭头由显式只读检查提供，与本地状态并存，不执行更新。
 * 作者 ddj 2026-08-26 / 2026-08-27 / 2026-08-31 / 2026-09-10 / 2026-09-16 / 2026-10-09
 */
import React from 'react'
import { IconFolderClose16, IconFolderOpen16, IconRefreshOutline16, fileIconEl } from '../../ui/icons.js'
import { rpc } from '../../rpc.js'
import { isSessionMissingError, sessionMissingDetail, sessionMissingTitle } from '../../sessionError.js'
import { ContextMenu } from '../../ui/ContextMenu.js'
import { WorkspaceFoldersDialog } from '../../ui/WorkspaceFoldersDialog.js'
import { buildTreeMenu } from '../contextMenu.js'
import { createTreeEntry } from '../menuItems.js'
import { createTargetDir } from '../createTarget.js'
import { explorerLoad, explorerSave } from '../../state/explorerCache.js'
import { entriesCacheGet, entriesCacheIsFresh, entriesCachePut } from '../../state/explorerEntriesCache.js'
import { setDragRef } from '../../dragRef.js'
import { workspaceScopeOf } from '../../state/scopeStore.js'
import { emitRefresh } from '../../events.js'
import { useExplorerReveal } from './useExplorerReveal.js'
import type { SidebarCtx } from '../types.js'
import { workspaceFolderName } from '../../workspaceFolders.js'
import { normalizeTreePath, resolveTreePath, treeAncestorsOf, treeSuffixWithinRoot } from '../../workspaceTree.js'

import { flattenWorkspaceTree, treeAnchorTop, treeRevealTop, treeWindow, TREE_ROW_HEIGHT } from './treeWindow.js'
const SAVE_DEBOUNCE_MS = 300
const FOLLOW_INTERVAL_MS = 10_000
const PREFETCH_MAX = 4
const PREFETCH_EXCLUDED = new Set(['node_modules', '.git', '.hg', '.svn', '.pnpm', '.pnpm-store'])
/** 外部文件变化重列去抖：一轮外部批量写入（如 agent 连写多文件）合并为一次重列。 */
const FILE_CHANGE_DEBOUNCE_MS = 400
/** 兼容 host 返回裸文案或附带路径的缺失目录错误。 */
const MISSING_DIR_PREFIX = '目录不存在'

/**
 * 比较两次目录列表（顺序即树行顺序）。仅比较显示相关字段，避免后台跟随
 * 命中相同列表时仍触发 setDirs 与整棵展开树的 React 重渲染。
 * @param a 旧列表
 * @param b 新列表
 * @returns 内容与顺序完全一致
 */
function sameTreeEntries(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const left = a[i]
    const right = b[i]
    if (!left || !right) return false
    if (left.name !== right.name || left.path !== right.path || left.type !== right.type || left.size !== right.size) return false
  }
  return true
}

// --region 行图标（官方原语：目录文件夹图标 + 文件类型图标；缺失时回落纯文本）

/**
 * 目录图标元素（官方 IconFolderOpen16/Close16）。
 * @author ddj 2026年09月10号
 * @param isOpen 目录是否展开
 * @returns 图标元素；原语缺失返回 null
 */
function dirIconEl(isOpen) {
  const Icon = isOpen ? IconFolderOpen16 : IconFolderClose16
  if (typeof Icon !== 'function') return null
  return React.createElement(Icon, { size: 16, className: 'edrv-tree-icon' })
}

// 文件图标元素（fileIconEl）已上移 icons.ts 共享（SVN 变更行同用），此处直接引用。

/**
 * 行图标分派：目录 → 文件夹图标，文件 → 官方类型图标。
 * @author ddj 2026年09月10号
 * @param e 目录条目（name/type）
 * @param isDir 是否目录
 * @param isOpen 目录是否展开
 * @returns 图标元素或 null
 */
function rowIconEl(e, isDir, isOpen) {
  return isDir ? dirIconEl(isOpen) : fileIconEl(e?.name)
}

/**
 * 刷新按钮图标（官方 IconRefreshOutline16；原语缺失回落文本 ⟳）。
 * @author ddj 2026年09月10号
 * @returns 图标元素或回落文本
 */
function refreshIconEl() {
  if (typeof IconRefreshOutline16 !== 'function') return '⟳'
  return React.createElement(IconRefreshOutline16, { size: 14 })
}

/**
 * 新建文件图标（标题栏按钮：带加号的文档）。
 * @returns 图标元素
 */
function newFileIconEl() {
  return React.createElement('svg', {
    width: 18, height: 18, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: false,
  },
    React.createElement('path', { d: 'M4 1.75h4.9l3.35 3.35v9.15H4z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
    React.createElement('path', { d: 'M8.9 1.75v3.35h3.35', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
    React.createElement('path', { d: 'M8 7.4v4.2M5.9 9.5h4.2', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
}

/**
 * 新建文件夹图标（标题栏按钮：带加号的文件夹）。
 * @returns 图标元素
 */
function newFolderIconEl() {
  return React.createElement('svg', {
    width: 18, height: 18, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true, focusable: false,
  },
    React.createElement('path', { d: 'M1.75 4.1h4.1l1.35 1.55h7.05v8.1H1.75z', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
    React.createElement('path', { d: 'M10.2 7.1v4.2M8.1 9.2h4.2', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
}
// --endregion

/** @private @author ddj 2026年10月10号 @param props Stable primitive row fields. @returns Official file icon row. */
function rowView(props) {
  const { path, name, type, depth, isDir, isOpen, pending, active, context, reveal, selected, onSelect, onContext, isRoot } = props
  /** @private @author ddj 2026年10月10号 Handle row activation. */
  function select() { onSelect(path, isDir) }
  /** @private @author ddj 2026年10月10号 @param event Context trigger. */
  function menu(event) { onContext(path, type, event, Boolean(isRoot)) }
  return React.createElement('div', {
    className: 'edrv-tree-row' + (isRoot ? ' edrv-tree-root' : '') + (selected ? ' edrv-tree-selected' : '') + (active ? ' edrv-tree-active' : '') + (context ? ' edrv-tree-context' : '')
      + (reveal ? ' edrv-tree-reveal' : ''),
    title: path, 'data-edrv-path': path,
    'data-edrv-dir': isDir ? '1' : undefined,
    'data-edrv-root': isRoot ? '1' : undefined,
    draggable: !isRoot,
    onDragStart: isRoot ? undefined : (event) => setDragRef(event, { path, isDir }),
    style: { paddingLeft: 6 + depth * 14 }, onClick: select, onContextMenu: menu,
  },
    React.createElement('span', { className: 'edrv-tree-chev' }, isDir ? (isOpen ? '▾' : '▸') : ''),
    React.createElement('span', { className: 'edrv-tree-iconbox' }, rowIconEl({ name }, isDir, isOpen)),
    React.createElement('span', { className: 'edrv-tree-name' + (type === 'other' ? ' edrv-tree-dim' : '') }, name),
    pending > 0 ? React.createElement('span', { className: 'edrv-tree-badge' }, String(pending)) : null)
}
const ExplorerRow = React.memo(rowView)

/**
 * 目录树面板主体（SWR：有缓存先渲染，无缓存才显示加载态；加载总在后台）。
 * @param props.ctx 面板共享上下文（sessionId/openFile/activePath/pendingByPath/fileMenuItems/notify）
 */
export function FileExplorer(props) {
  const ctx = props?.ctx
  const sessionId = ctx?.sessionId
  const workspaceFolders = ctx?.workspaceFolders
  const cwd = ctx?.cwd ?? null
  // 状态作用域：展开树/条目缓存按工作区隔离（同工作区切对话恢复同一份），无 cwd 回退会话
  const scope = ctx?.scope ?? workspaceScopeOf(null, sessionId)
  const scopeRef = React.useRef(scope)
  scopeRef.current = scope
  const openFile = ctx?.openFile
  const activePath = ctx?.activePath ?? null
  const pendingByPath = ctx?.pendingByPath ?? {}
  // 工作区根：DSH 工作区的 environment resources（首项为主目录）；数据未就绪时回退会话 cwd 单根。
  const providedRoots = ctx?.workspaceRoots?.roots
  const rootsKey = Array.isArray(providedRoots) && providedRoots.length
    ? providedRoots.map((root) => normalizeTreePath(root.path) + '\u0000' + String(root.name ?? '') + '\u0000' + (root.main ? '1' : '0')).join('\n')
    : 'cwd:' + normalizeTreePath(cwd)
  const roots = React.useMemo(() => {
    const source = Array.isArray(providedRoots) && providedRoots.length ? providedRoots : null
    if (source) {
      const seen = new Set()
      const out = []
      for (const root of source) {
        const path = normalizeTreePath(root.path)
        if (!path || seen.has(path)) continue
        seen.add(path)
        out.push({ path, name: root.name || workspaceFolderName(path), main: root.main === true })
      }
      if (out.length) return out
    }
    const base = normalizeTreePath(cwd)
    return base ? [{ path: base, name: workspaceFolderName(base), main: true }] : []
  }, [rootsKey])
  const rootsRef = React.useRef(roots)
  rootsRef.current = roots
  const cwdRef = React.useRef(cwd)
  cwdRef.current = cwd
  const multiRoot = roots.length > 1
  const [dirs, setDirs] = React.useState({}) // 绝对目录路径 → 最新条目（本会话内存态）
  const [expanded, setExpanded] = React.useState({})
  const [loading, setLoading] = React.useState({})
  const [errors, setErrors] = React.useState({}) // 绝对目录路径 → 错误文案（根目录失败显示顶部横幅；子目录在展开处内联显示）
  const [menu, setMenu] = React.useState(null) // 右键菜单 { x, y, target }
  const [selected, setSelected] = React.useState(null) // 标题栏新建按钮的落点（最近选中/右键的树条目）
  const [foldersOpen, setFoldersOpen] = React.useState(false) // 工作区文件夹管理弹窗
  // 各状态 ref 镜像：定时器/监听用最新闭包
  const tokensRef = React.useRef({})
  const expandedRef = React.useRef({})
  expandedRef.current = expanded
  const loadingRef = React.useRef({})
  loadingRef.current = loading
  const dirsRef = React.useRef({})
  dirsRef.current = dirs
  const saveTimerRef = React.useRef(null)
  const loadDirRef = React.useRef(null)
  const refreshRef = React.useRef(null)
  const treeRef = React.useRef(null) // 唯一目录树滚动容器
  const [viewport, setViewport] = React.useState({ scope, top: 0, height: 0 })
  const reloadDirRef = React.useRef(null) // loadDir 最新闭包（文件变化监听读取，防陈旧闭包）
  const changedTimerRef = React.useRef(null) // 文件变化合并去抖计时器
  const changedDirRef = React.useRef(new Set()) // 待重列的绝对目录集合（去抖窗口内合并）
  const knownRootsRef = React.useRef({ scope: null, paths: new Set() })

  /** 渲染取数（绝对目录路径）：内存态 → 本地条目缓存 → null（显示加载态）。 */
  const entriesOf = (dir) => dirsRef.current[dir] ?? entriesCacheGet(scope, dir) ?? null

  /**
   * @private
   * @author ddj 2026年10月23号
   * @description 移除已删除目录的展开记录，经现有防抖持久化自愈；不改请求 token，保留 finally 的加载态清理。
   * @param rel 已确认缺失的非根绝对目录
   */
  function dropDeadDir(rel) {
    setExpanded(removeExpansion)

    /** @private @author ddj 2026年10月23号 @param prev 当前展开映射。 @returns 移除失效目录后的展开映射。 */
    function removeExpansion(prev) {
      if (prev[rel] !== true) return prev
      const next = Object.assign({}, prev)
      delete next[rel]
      return next
    }
  }

  /** 预取子目录：≤4 个、排除重型目录、缓存新鲜跳过、已加载跳过、不级联。 */
  const prefetchDirs = (dir, entries) => {
    const want = []
    for (const e of entries) {
      if (e.type !== 'directory') continue
      if (PREFETCH_EXCLUDED.has(e.name)) continue
      if (entriesCacheIsFresh(scope, e.path)) continue
      if (dirsRef.current[e.path] !== undefined) continue
      want.push(e.path)
      if (want.length >= PREFETCH_MAX) break
    }
    for (const sub of want) void loadDir(sub, {})
  }

  /**
   * 后台加载目录（绝对路径）：token 守卫防乱序；force 跳过索引命中强制实列；
   * 非 force 且已在途时跳过（避免轮询打断用户展开的响应）。
   */
  const loadDir = (dir, opts) => {
    const force = opts?.force === true
    const doPrefetch = opts?.prefetch === true
    // 10s 后台跟随静默刷新已加载目录：不切 loading 态、不重复渲染相同列表。
    const silent = opts?.silent === true && !!entriesOf(dir)
    if (!force && loadingRef.current[dir]) return
    const tokens = tokensRef.current
    const token = (tokens[dir] || 0) + 1
    tokens[dir] = token
    loadingRef.current = Object.assign({}, loadingRef.current, { [dir]: true })
    if (!silent) setLoading((prev) => Object.assign({}, prev, { [dir]: true }))
    setErrors((prev) => {
      if (!(dir in prev)) return prev
      const next = Object.assign({}, prev)
      delete next[dir]
      return next
    })
    const args = { sessionId, path: dir }
    if (force) args.force = true
    rpc('edrv.listDir', args).then((res) => {
      if (scopeRef.current !== scope || tokensRef.current !== tokens || tokens[dir] !== token) return
      if (res && res.ok && Array.isArray(res.entries)) {
        setDirs((prev) => {
          const current = prev[dir]
          if (current && sameTreeEntries(current, res.entries)) return prev
          return Object.assign({}, prev, { [dir]: res.entries })
        })
        entriesCachePut(scope, dir, res.entries)
        if (doPrefetch) prefetchDirs(dir, res.entries)
      } else if (!entriesOf(dir)) {
        // 保留有缓存时的 SWR 降级；仅缺失的子目录自愈，根目录错误必须继续展示。
        const message = res?.error ? String(res.error) : '读取目录失败'
        const isRoot = rootsRef.current.some((root) => root.path === dir)
        if (!isRoot && message.startsWith(MISSING_DIR_PREFIX)) {
          dropDeadDir(dir)
          return
        }
        setErrors((prev) => Object.assign({}, prev, { [dir]: message }))
      }
    }).catch((e) => {
      if (scopeRef.current !== scope || tokensRef.current !== tokens || tokens[dir] !== token) return
      if (!entriesOf(dir)) {
        setErrors((prev) => Object.assign({}, prev, { [dir]: '读取目录异常:' + String(e) }))
      }
    }).finally(() => {
      if (scopeRef.current !== scope || tokensRef.current !== tokens || tokens[dir] !== token) return
      if (silent) {
        // 静默轮询未改 React loading 态，仅清理内存中的在途守卫。
        const next = Object.assign({}, loadingRef.current)
        delete next[dir]
        loadingRef.current = next
        return
      }
      setLoading((prev) => {
        if (!(dir in prev)) return prev
        const next = Object.assign({}, prev)
        delete next[dir]
        return next
      })
    })
  }
  loadDirRef.current = loadDir

  const toggle = (dir) => {
    const isRoot = rootsRef.current.some((root) => root.path === dir)
    // 多根根行缺省为展开（仅显式 false 折叠）；普通目录缺省为折叠。
    const open = isRoot ? expanded[dir] !== false : expanded[dir] === true
    if (open) {
      setExpanded((prev) => Object.assign({}, prev, { [dir]: false }))
      return
    }
    setExpanded((prev) => Object.assign({}, prev, { [dir]: true }))
    void loadDir(dir, { prefetch: true })
  }

  /** @private @author ddj 2026年10月14号 @param path Safe absolute tree path. Expands only the ancestor chain and reuses available directory entries. */
  function prepareReveal(path) {
    const ancestors = treeAncestorsOf(path, rootsRef.current)
    if (!ancestors.length) return
    setExpanded(expandParents)
    for (const dir of ancestors) {
      if (entriesOf(dir)) continue
      void loadDir(dir, { prefetch: false })
    }
    /** @private @author ddj 2026年10月14号 @param prev Current expansion map. @returns Expanded ancestor map. */
    function expandParents(prev) {
      const next = Object.assign({}, prev)
      for (const dir of ancestors) {
        const isRoot = rootsRef.current.some((root) => root.path === dir)
        // 多根根行缺省展开；仅当之前显式折叠时补回 true，避免把根写进展开列表后引发多余刷新。
        if (isRoot && prev[dir] !== false) continue
        next[dir] = true
      }
      return next
    }
  }

  const refresh = (event) => {
    if (event?.detail?.scope && event.detail.scope !== scope) return
    if (event?.detail?.paths?.length) { for (const path of event.detail.paths) onFileChanged(path); return }
    const currentRoots = rootsRef.current
    const rootPaths = new Set(currentRoots.map((root) => root.path))
    const next = {}
    for (const [dir, flag] of Object.entries(expandedRef.current)) {
      // 保留展开的目录；多根根行的显式折叠(false)也要保留，刷新后不能自动弹开。
      if (flag === true || (flag === false && rootPaths.has(dir))) next[dir] = flag
    }
    tokensRef.current = {}
    loadingRef.current = {}
    setMenu(null)
    setErrors({})
    // SWR：保留旧条目不清空，后台强制重列（force 跳过索引）
    setLoading({})
    setExpanded(next)
    expandedRef.current = next
    const targets = []
    for (const root of currentRoots) {
      if (currentRoots.length > 1 && next[root.path] === false) continue
      targets.push(root.path)
    }
    for (const [dir, flag] of Object.entries(next)) {
      if (flag === true && !targets.includes(dir)) targets.push(dir)
    }
    for (const dir of targets) void loadDir(dir, { force: true, prefetch: true })
  }
  refreshRef.current = refresh
  reloadDirRef.current = loadDir

  /**
   * 磁盘文件变化（外部写入/删除/改名）：把变化路径的父目录并入待重列集合，
   * 去抖合并后对「已展开且存在」的目录强制重列（force 跳过 host 索引命中）。
   * host 侧 fileVersions 已顺手失效目录树缓存，这里补上「已渲染行」的即时刷新。
   * @author ddj 2026年09月15号
   * @param path 发生变化的文件路径（相对会话 cwd 或绝对路径；解析到所属工作区根）
   */
  const onFileChanged = (path) => {
    if (typeof path !== 'string' || !path) return
    const absolute = resolveTreePath(path, cwdRef.current, rootsRef.current)
    if (!absolute) return
    const ancestors = treeAncestorsOf(absolute, rootsRef.current)
    if (!ancestors.length) return
    // 变化条目的父目录总是需要重列；其已展开的祖先目录（可能聚合了子目录状态）一并刷新。
    changedDirRef.current.add(ancestors[ancestors.length - 1])
    for (const dir of ancestors.slice(0, -1)) {
      if (expandedRef.current[dir] === true) changedDirRef.current.add(dir)
    }
    if (changedTimerRef.current) return
    changedTimerRef.current = window.setTimeout(() => {
      changedTimerRef.current = null
      const targets = [...changedDirRef.current]
      changedDirRef.current.clear()
      const currentRoots = rootsRef.current
      for (const dir of targets) {
        const isRoot = currentRoots.some((root) => root.path === dir)
        if (isRoot) {
          if (currentRoots.length > 1 && expandedRef.current[dir] === false) continue
        } else if (expandedRef.current[dir] !== true) continue
        void reloadDirRef.current?.(dir, { force: true, prefetch: false })
      }
    }, FILE_CHANGE_DEBOUNCE_MS)
  }

  // edrv:file-changed（外部改动同步）：按变化路径强制重列对应目录（去抖合并）
  React.useEffect(() => {
    const handler = (event) => {
      if (event?.detail?.scope && event.detail.scope !== scopeRef.current) return
      for (const path of event?.detail?.paths ?? [event?.detail?.path]) onFileChanged(path)
    }
    window.addEventListener('edrv:file-changed', handler)
    return () => {
      window.removeEventListener('edrv:file-changed', handler)
      if (changedTimerRef.current) { clearTimeout(changedTimerRef.current); changedTimerRef.current = null }
      changedDirRef.current.clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  React.useEffect(() => {
    const currentRoots = rootsRef.current
    tokensRef.current = {}
    loadingRef.current = {}
    dirsRef.current = {}
    expandedRef.current = {}
    setDirs({})
    setLoading({})
    setErrors({})
    setMenu(null)
    setSelected(null)
    setFoldersOpen(false)
    // 恢复上次展开状态（对齐 VSCode：持久化展开路径，条目缓存即时渲染、后台刷新）；
    // 旧版本缓存的相对路径按当前 cwd/工作区根迁移为绝对树路径。
    const cached = scope ? explorerLoad(scope) : null
    const restored = cached?.expanded ?? []
    const next = {}
    for (const dir of restored) {
      const resolved = resolveTreePath(dir, cwdRef.current, currentRoots)
      if (resolved) next[resolved] = true
    }
    expandedRef.current = next
    setExpanded(next)
    knownRootsRef.current = { scope, paths: new Set(currentRoots.map((root) => root.path)) }
    const load = loadDirRef.current
    for (const root of currentRoots) load?.(root.path, { prefetch: true })
    for (const dir of Object.keys(next)) load?.(dir, { prefetch: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope])

  // 工作区文件夹变化（弹窗增删/设为主目录）：立即加载新根，并清理已移除根的折叠记录。
  React.useEffect(() => {
    const currentRoots = rootsRef.current
    if (!currentRoots.length) {
      knownRootsRef.current = { scope, paths: new Set() }
      return
    }
    const known = knownRootsRef.current
    const sameScope = known.scope === scope
    const knownPaths = sameScope ? known.paths : new Set()
    const added = currentRoots.filter((root) => !knownPaths.has(root.path)).map((root) => root.path)
    knownRootsRef.current = { scope, paths: new Set(currentRoots.map((root) => root.path)) }

    setExpanded((prev) => {
      const next = {}
      let changed = false
      for (const [dir, flag] of Object.entries(prev)) {
        if (currentRoots.some((root) => treeSuffixWithinRoot(root.path, dir) !== null)) next[dir] = flag
        else changed = true
      }
      if (!changed) return prev
      expandedRef.current = next
      return next
    })

    // 新加入的文件夹：即时加载；移除后重新加入时即使内存里还有旧条目也强制刷新。
    for (const dir of added) void loadDir(dir, { force: knownPaths.size > 0, prefetch: true })
    for (const root of currentRoots) {
      if (added.includes(root.path)) continue
      if (!entriesOf(root.path)) void loadDir(root.path, { prefetch: true })
    }
    for (const [dir, flag] of Object.entries(expandedRef.current)) {
      if (flag !== true) continue
      if (!currentRoots.some((root) => treeSuffixWithinRoot(root.path, dir) !== null)) continue
      if (!entriesOf(dir)) void loadDir(dir, { prefetch: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootsKey])

  // 展开状态防抖写回 localStorage（重启后恢复展开结构；按工作区作用域隔离）
  React.useEffect(() => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
    if (!scope) return
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      const expandedList = Object.keys(expanded).filter((k) => expanded[k] === true)
      explorerSave(scope, { root: roots[0]?.path ?? null, expanded: expandedList })
    }, SAVE_DEBOUNCE_MS)
    return () => {
      if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null }
    }
  }, [expanded, rootsKey, scope])

  // edrv:refresh（差异决策/回滚后）：保留旧条目，强制后台重列
  React.useEffect(() => {
    const onRefresh = (event) => refreshRef.current?.(event)
    window.addEventListener('edrv:refresh', onRefresh)
    return () => window.removeEventListener('edrv:refresh', onRefresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const activeTreePath = resolveTreePath(activePath, cwd, roots)
  // 待处理差异角标：差异记录路径可能是绝对或 cwd 相对，统一解析成树的绝对路径。
  const pendingForTree = React.useMemo(() => {
    const out = {}
    for (const [key, count] of Object.entries(pendingByPath)) {
      const n = Number(count) || 0
      if (n <= 0) continue
      const treePath = resolveTreePath(key, cwd, roots)
      if (!treePath) continue
      out[treePath] = Math.max(out[treePath] ?? 0, n)
    }
    return out
  }, [pendingByPath, cwd, rootsKey])

  // 10s 轻量跟随：可见的根与已展开目录后台刷新（命中 host 索引，近零成本），树跟随 agent 写入
  React.useEffect(() => {
    if (!scope) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      const currentRoots = rootsRef.current
      if (!currentRoots.length) return
      const multi = currentRoots.length > 1
      const targets = new Set()
      for (const root of currentRoots) {
        if (multi && expandedRef.current[root.path] === false) continue
        targets.add(root.path)
      }
      for (const dir of Object.keys(expandedRef.current)) {
        if (expandedRef.current[dir] === true) targets.add(dir)
      }
      for (const dir of targets) loadDirRef.current?.(dir, { silent: true })
    }, FOLLOW_INTERVAL_MS)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope])

  /** @private @author ddj 2026年10月22号 @returns Complete expanded model; icon-only updates do not flatten again. */
  function flatten() { return flattenWorkspaceTree(roots, entriesOf, expanded, loading, errors) }
  const treeRows = React.useMemo(flatten, [dirs, expanded, loading, errors, scope, rootsKey])
  // 选中条目被删除、改名或被折叠祖先隐藏后，工具栏新建回到工作区根目录
  React.useEffect(() => {
    if (!selected || !selected.path) return
    if (treeRows.some((row) => row.e?.path === selected.path)) return
    if (roots.some((root) => root.path === selected.path)) return
    setSelected(null)
  }, [selected, treeRows, rootsKey])
  const previousRows = React.useRef({ scope, rows: treeRows })
  let anchoredTop = 0
  if (viewport.scope === scope) {
    anchoredTop = viewport.top
    if (previousRows.current.scope === scope && previousRows.current.rows !== treeRows) {
      anchoredTop = treeAnchorTop(previousRows.current.rows, treeRows, viewport.top)
    }
  }
  const currentViewport = { top: anchoredTop, height: viewport.height }
  const windowRows = treeWindow(treeRows.length, currentViewport)

  /** @private @author ddj 2026年10月22号 Read current geometry after scroll, resize or scope restoration. */
  function measureTree() {
    const host = treeRef.current
    if (!host || host.clientHeight <= 0) return
    setViewport({ scope, top: host.scrollTop, height: host.clientHeight })
  }
  const scrollFrame = React.useRef(null)
  /** @private @author ddj 2026年10月22号 Coalesce high-frequency scrolling into one measured render per frame. */
  function scrollTree() {
    if (scrollFrame.current !== null) return
    scrollFrame.current = requestAnimationFrame(readScroll)
  }
  /** @private @author ddj 2026年10月22号 Read only after the pending animation frame fires. */
  function readScroll() { scrollFrame.current = null; measureTree() }
  /** @private @author ddj 2026年10月22号 @returns Resize observer and pending frame cleanup. Keep hidden trees measurable when shown. */
  function watchTree() {
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measureTree) : null
    if (treeRef.current) observer?.observe(treeRef.current)
    measureTree()
    /** @private @author ddj 2026年10月22号 Stop all viewport callbacks owned by this scope. */
    function cleanup() {
      observer?.disconnect()
      if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = null
    }
    return cleanup
  }
  React.useLayoutEffect(watchTree, [scope])
  /** @private @author ddj 2026年10月22号 Clamp actual scroll after collapse, filtering, or workspace switch. */
  function clampTree() {
    const host = treeRef.current
    previousRows.current = { scope, rows: treeRows }
    if (!host || host.clientHeight <= 0) return
    if (host.scrollTop !== windowRows.top) host.scrollTop = windowRows.top
    if (viewport.scope !== scope || viewport.top !== windowRows.top) {
      setViewport({ scope, top: windowRows.top, height: host.clientHeight })
    }
  }
  React.useLayoutEffect(clampTree, [scope, windowRows.top, treeRows])
  /** @private @author ddj 2026年10月22号 @param path Requested file. @returns Whether its complete model row is available. */
  function locateTree(path) {
    const host = treeRef.current
    if (!host) return false
    const top = treeRevealTop(treeRows, path, { top: host.scrollTop, height: host.clientHeight })
    if (top === null) return false
    host.scrollTop = top
    setViewport({ scope, top, height: host.clientHeight })
    return true
  }
  // 定位由完整数据索引兑现，目标无需预先挂载 DOM；异步祖先加载后 hook 会重试。
  const { revealPath } = useExplorerReveal({
    scope, activePath, treeRef, prepare: prepareReveal, locate: locateTree,
    // 页签路径可能是 cwd 相对（cwd 内）或绝对（额外工作区根），统一解析成树的绝对路径。
    resolvePath: (path) => resolveTreePath(path, cwd, roots),
    resolveKey: rootsKey,
  })
  /** @private @author ddj 2026年10月10号 @param path Row path. @param isDir Row kind. Routes selection through latest callback. */
  function selectRow(path, isDir) {
    setSelected({ path, type: isDir ? 'directory' : 'file' })
    if (isDir) toggle(path); else openFile?.(path)
  }
  const selectRef = React.useRef(selectRow)
  selectRef.current = selectRow
  /** @private @author ddj 2026年10月10号 @param path Row path. @param type Entry type. @param event Context trigger. @param isRoot Whether the target is a workspace folder root row. */
  function contextRow(path, type, event, isRoot) {
    event.preventDefault(); event.stopPropagation()
    setSelected({ path, type })
    setMenu({ scope, x: event.clientX, y: event.clientY, target: { path, type, ...(isRoot ? { root: true } : {}) } })
  }
  const onSelect = React.useCallback((path, isDir) => selectRef.current(path, isDir), [])
  const onContext = React.useCallback((path, type, event, isRoot) => contextRow(path, type, event, isRoot), [scope])
  const rootName = multiRoot
    ? (ctx?.workspaceRoots?.title || '工作区 (' + roots.length + ')')
    : (roots[0]?.name || '工作区')
  const rootsTooltip = roots.map((root) => root.path).join('\n')

  /** @private @author ddj 2026年10月10号 @param row Flat descriptor. @returns Memo row; unaffected status objects retain identity. */
  function renderRow(row) {
    if (!row.e) return React.createElement('div', { key: row.key, className: 'edrv-tree-loading', style: { paddingLeft: 6 + row.depth * 14 } }, row.text)
    const { e, depth, isDir, isOpen } = row
    const isRoot = row.root === true
    return React.createElement(ExplorerRow, { key: e.path, path: e.path, name: e.name, type: e.type, depth, isDir, isOpen,
      isRoot,
      pending: isDir ? 0 : pendingForTree[e.path] ?? 0, active: !isDir && e.path === activeTreePath,
      selected: Boolean(selected?.path && e.path === selected.path),
      context: Boolean(menu && menuEntries.length && menu.target.path === e.path), reveal: revealPath === e.path,
      onSelect, onContext })
  }

  // 面板区右键（空白处）→ 工作区根目录菜单；行内右键已在 rowEl 阻止冒泡。
  const onPanelContext = (ev) => {
    ev.preventDefault()
    ev.stopPropagation()
    if (!ev.currentTarget.contains(ev.target)) return
    // 单根：空白处等价于根目录（新建/粘贴落在根）；多根：空白处没有确定落点，只提供工作区文件夹管理。
    setSelected(roots.length === 1 ? { path: roots[0].path, type: 'directory' } : null)
    setMenu({
      scope, x: ev.clientX, y: ev.clientY,
      target: { path: roots.length === 1 ? roots[0].path : '', type: 'directory', root: true },
    })
  }
  /** 左键点击目录树空白处 → 取消行选择（标题栏新建回到工作区根目录）。 */
  function onTreeClick(ev) {
    const target = ev.target
    if (target instanceof Element && target.closest('.edrv-tree-row')) return
    setSelected(null)
  }
  const menuValid = menu?.scope === scope && (
    menu.target.path === ''
    || roots.some((root) => root.path === menu.target.path)
    || treeRows.some((row) => row.e?.path === menu.target.path)
  )
  /** @private @author ddj 2026年10月22号 Close stale path menus instead of rebinding recycled rows. */
  function closeLostMenu() { if (menu && !menuValid) setMenu(null) }
  React.useEffect(closeLostMenu, [menu, menuValid])
  // 当前右键目标的可视菜单项（构建时过滤/排序，registry 变化下次打开生效）。
  const menuEntries = menuValid
    ? [
        ...buildTreeMenu(ctx?.fileMenuItems, menu.target, ctx).map((item) => ({
          id: item.id,
          label: item.label,
          danger: item.danger,
          disabled: item.disabled,
          separator: item.separator,
          onClick: () => item.run(menu.target, ctx),
        })),
        // 工作区根行/空白处的附加入口：管理工作区文件夹（添加/移除）。
        ...(workspaceFolders && menu.target.type === 'directory' && (menu.target.root === true || menu.target.path === '')
          ? [{
              id: 'edrv-workspace-folders',
              label: '工作区文件夹…',
              separator: true,
              onClick: () => { setMenu(null); setFoldersOpen(true) },
            }]
          : []),
      ]
    : []

  // 标题栏新建文件/新建文件夹：落点 = 选中目录（选中文件时取其父目录；未选择为根目录）
  const targetDir = createTargetDir(selected) || roots[0]?.path || ''
  const targetLabel = targetDir || '工作区根目录'
  const canCreate = Boolean(ctx?.sessionId && typeof ctx?.prompt === 'function' && targetDir)
  const createIn = (kind) => {
    if (!canCreate) { ctx?.notify?.('名称输入不可用'); return }
    void createTreeEntry({ path: targetDir, type: 'directory' }, ctx, kind)
  }

  // 顶部横幅只展示根目录的失败；子目录错误（例如展开无权限目录）留在展开处内联显示。
  // 跨端会话缺失：裸错误替换为友好标题 + 详情（重试仍保留，会话在本端可用后即恢复）
  const rawErrorText = roots.map((root) => errors[root.path]).find((text) => typeof text === 'string' && text) ?? null
  const sessionMissing = isSessionMissingError(rawErrorText)
  const errorText = rawErrorText === null
    ? null
    : sessionMissing ? sessionMissingTitle() + '：' + sessionMissingDetail() : rawErrorText

  return React.createElement('div', { className: 'edrv-side-panel', onContextMenu: onPanelContext },
    React.createElement('div', { className: 'edrv-side-head' },
      React.createElement('span', { className: 'edrv-side-title' }, '资源管理器'),
      (workspaceFolders
        ? React.createElement('button', {
            type: 'button',
            className: 'edrv-side-root edrv-side-root-btn',
            title: '管理工作区文件夹（添加 / 移除）' + (rootsTooltip ? ' — ' + rootsTooltip : ''),
            'aria-haspopup': 'dialog',
            onClick: () => setFoldersOpen(true),
          },
            React.createElement('span', { className: 'edrv-side-root-name' }, rootName),
            React.createElement('span', { className: 'edrv-side-root-caret', 'aria-hidden': true }, '▾'))
        : React.createElement('span', { className: 'edrv-side-root', title: rootsTooltip }, rootName)),
      React.createElement('span', { style: { flex: 1 } }),
      React.createElement('button', {
        className: 'edrv-side-btn edrv-side-btn-new',
        title: canCreate ? '新建文件 — ' + targetLabel : '新建文件（当前不可用）',
        'aria-label': '新建文件',
        disabled: !canCreate,
        onClick: () => createIn('file'),
      }, newFileIconEl()),
      React.createElement('button', {
        className: 'edrv-side-btn edrv-side-btn-new',
        title: canCreate ? '新建文件夹 — ' + targetLabel : '新建文件夹（当前不可用）',
        'aria-label': '新建文件夹',
        disabled: !canCreate,
        onClick: () => createIn('directory'),
      }, newFolderIconEl()),
      React.createElement('button', { className: 'edrv-side-btn', title: '刷新目录树', onClick: () => emitRefresh({ scope, kind: 'unknown' }) }, refreshIconEl())),
    (errorText
        ? React.createElement('div', { className: 'edrv-tree-error' },
            React.createElement('span', null, String(errorText)),
            React.createElement('button', { className: 'edrv-side-btn', onClick: () => emitRefresh({ scope, kind: 'unknown' }) }, '重试'))
        : null),
    React.createElement('div', { className: 'edrv-tree edrv-tree-virtual', ref: treeRef, onScroll: scrollTree, onClick: onTreeClick },
      React.createElement('div', { 'aria-hidden': true, style: { height: windowRows.start * TREE_ROW_HEIGHT } }),
      treeRows.slice(windowRows.start, windowRows.end).map(renderRow),
      React.createElement('div', { 'aria-hidden': true, style: { height: (treeRows.length - windowRows.end) * TREE_ROW_HEIGHT } })),

    (menu && menuEntries.length
      ? React.createElement(ContextMenu, { x: menu.x, y: menu.y, entries: menuEntries, onClose: () => setMenu(null) })
      : null),
    (foldersOpen && workspaceFolders
      ? React.createElement(WorkspaceFoldersDialog, {
          bridge: workspaceFolders,
          sessionId,
          cwd: ctx?.cwd ?? null,
          onClose: () => setFoldersOpen(false),
        })
      : null))
}
