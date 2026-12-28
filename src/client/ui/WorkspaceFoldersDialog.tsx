/**
 * DSHCode client — 工作区文件夹管理对话框。
 *
 * 通过官方客户端 workspaces 服务读取当前会话所属工作区的 environment resources，
 * 并直接写回 updateEnvironment：添加、移除、设为主目录。目录修改作用于该工作区
 * 的全部会话（已有会话下一轮生效），不改变当前会话的 cwd。
 */
import React from 'react'
import { ModalShell } from './ModalShell.js'
import {
  appendWorkspaceFolder,
  environmentOf,
  findSessionWorkspace,
  makeMainWorkspaceFolder,
  removeWorkspaceFolder,
  workspaceFolderAddErrorText,
  workspaceFolderErrorText,
  workspaceFolderName,
  workspaceFolderRows,
  type EnvironmentSummary,
  type WorkspaceDirectoryResource,
  type WorkspaceFoldersBridge,
  type WorkspaceListSnapshot,
} from '../workspaceFolders.js'

interface WorkspaceFoldersDialogProps {
  bridge: WorkspaceFoldersBridge
  sessionId?: string
  cwd?: string | null
  onClose: () => void
}

const EMPTY_UNAVAILABLE: ReadonlySet<string> = new Set()
const noopSubscribe = (_listener: () => void): (() => void) => () => {}
const emptyUnavailable = (): ReadonlySet<string> => EMPTY_UNAVAILABLE

/**
 * 文件夹图标（弹窗列表）。
 * @returns SVG 元素
 */
function FolderGlyph(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path d="M1.75 4.1h4.1l1.35 1.55h7.05v8.1H1.75z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * 工作区文件夹管理对话框。
 * @param props.bridge 客户端工作区桥
 * @param props.sessionId 当前会话
 * @param props.cwd 当前会话目录（仅用于说明）
 * @param props.onClose 关闭回调
 * @returns 弹窗元素
 */
export function WorkspaceFoldersDialog({ bridge, sessionId, cwd, onClose }: WorkspaceFoldersDialogProps): React.ReactElement {
  const list = React.useSyncExternalStore(bridge.list.subscribe, bridge.list.getSnapshot, bridge.list.getSnapshot)
  const environments = React.useSyncExternalStore(
    bridge.environments.subscribe,
    bridge.environments.getSnapshot,
    bridge.environments.getSnapshot,
  )
  const unavailableSource = bridge.unavailable
  const unavailableSubscribe = React.useMemo(
    () => (unavailableSource ? (listener: () => void) => unavailableSource.subscribe(listener) : noopSubscribe),
    [unavailableSource],
  )
  const unavailableSnapshot = React.useMemo(
    () => (unavailableSource ? () => unavailableSource.getSnapshot() : emptyUnavailable),
    [unavailableSource],
  )
  const unavailable = React.useSyncExternalStore(unavailableSubscribe, unavailableSnapshot, unavailableSnapshot)

  const [busy, setBusy] = React.useState(false)
  const [picking, setPicking] = React.useState(false)
  const [manualOpen, setManualOpen] = React.useState(false)
  const [manualPath, setManualPath] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const busyRef = React.useRef(false)
  const alive = React.useRef(true)
  React.useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const listSnapshot = list as WorkspaceListSnapshot
  const items = Array.isArray(listSnapshot?.items) ? listSnapshot.items : []
  const envList = Array.isArray(environments) ? environments as readonly EnvironmentSummary[] : []
  const workspace = findSessionWorkspace(items, sessionId, cwd, envList)
  const environment = environmentOf(envList, workspace)
  const resources: WorkspaceDirectoryResource[] = Array.isArray(environment?.resources)
    ? (environment.resources as readonly WorkspaceDirectoryResource[]).filter((item) => item && item.kind === 'dir')
    : []
  const folders = workspaceFolderRows(resources, unavailable)
  const pathsKey = resources.map((item) => item.path).join('\n')
  const loadingList = !items.length && !workspace
  const canEdit = Boolean(workspace && environment)

  // 动态检查已保存目录的可用性（DSH Host 不 watch 目录，这里在打开/目录变更时询问）。
  React.useEffect(() => {
    if (!workspace || !environment || !bridge.checkResources) return
    void Promise.resolve(bridge.checkResources(resources)).catch(() => {})
    // resources 的长度/内容由 pathsKey 代表；不需要把数组身份放入依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace?.workspaceId, environment?.environmentId, pathsKey, bridge])

  /**
   * 写回完整目录列表。
   * @param next 新列表
   * @param okMessage 成功提示
   * @returns 是否成功
   */
  async function save(next: WorkspaceDirectoryResource[], okMessage: string): Promise<boolean> {
    if (busyRef.current || !workspace || !environment || !bridge.updateEnvironment) return false
    busyRef.current = true
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await bridge.updateEnvironment(workspace.defaultEnvironmentId, next)
      if (alive.current) setNotice(okMessage)
      // 与官方「编辑工作区」对话框一致：若当前是空白草稿会话，让它跟随新的主目录。
      try { bridge.realignBlank?.(workspace.workspaceId) } catch { /* 可选导航提示，不影响已保存的目录 */ }
      return true
    } catch (cause) {
      if (alive.current) setError(workspaceFolderErrorText(cause))
      return false
    } finally {
      busyRef.current = false
      if (alive.current) setBusy(false)
    }
  }

  /**
   * 添加一个路径（先校验，再写回）。
   * @param raw 绝对路径
   * @returns 是否添加成功
   */
  async function addPath(raw: string): Promise<boolean> {
    const appended = appendWorkspaceFolder(resources, raw)
    if (!appended.ok) {
      setError(workspaceFolderAddErrorText(appended.reason))
      return false
    }
    const ok = await save(appended.resources, '已添加文件夹')
    if (ok && alive.current) {
      setManualPath('')
      setManualOpen(false)
    }
    return ok
  }

  /** 打开选择器；无原生选择器或选择器不可用时改为手输绝对路径。 */
  async function startAdd(): Promise<void> {
    if (busyRef.current || !canEdit) return
    setError(null)
    setNotice(null)
    const canPick = typeof bridge.pickDirectory === 'function' && bridge.pickerKind !== 'browse'
    if (!canPick) {
      setManualOpen(true)
      return
    }
    busyRef.current = true
    setPicking(true)
    try {
      const picked = await bridge.pickDirectory?.()
      if (picked && alive.current) {
        busyRef.current = false
        setPicking(false)
        await addPath(picked)
        return
      }
    } catch (cause) {
      if (alive.current) {
        const detail = cause instanceof Error ? cause.message : String(cause ?? '')
        setManualOpen(true)
        setError('无法打开文件夹选择器' + (detail ? '：' + detail : '') + '。请在下方输入绝对路径。')
      }
    } finally {
      busyRef.current = false
      if (alive.current) setPicking(false)
    }
  }

  /** 从工作区移除（不删除磁盘文件）。 */
  function removePath(path: string): void {
    const next = removeWorkspaceFolder(resources, path)
    if (!next) {
      setError('工作区至少需要保留一个文件夹')
      return
    }
    void save(next, '已从工作区移除文件夹')
  }

  /** 把某个文件夹移到首位（新会话的主目录）。 */
  function makeMain(path: string): void {
    const next = makeMainWorkspaceFolder(resources, path)
    if (!next) return
    void save(next, '已设为工作区主目录')
  }

  /** 手动路径表单提交。 */
  function submitManual(): void {
    if (busyRef.current || picking) return
    void addPath(manualPath)
  }

  const title = '工作区文件夹'
  const workspaceTitle = workspace?.title || workspaceFolderName(workspace?.path) || '工作区'
  const footer = (
    <div className="vsm-mcp-dialog-actions">
      <button type="button" onClick={onClose}>关闭</button>
    </div>
  )

  let content: React.ReactNode
  if (!workspace && loadingList) {
    content = <div className="edrv-wsf-empty" role="status">正在读取工作区…</div>
  } else if (!workspace) {
    content = (
      <>
        <div className="edrv-wsf-error" role="alert">当前会话没有关联到 DSH 工作区。</div>
        <p className="edrv-wsf-hint">请先在「会话、工作区与设置」中为该会话选择工作区。</p>
      </>
    )
  } else if (!environment) {
    content = <div className="edrv-wsf-empty" role="status">正在读取工作区目录…</div>
  } else {
    content = (
      <>
        <div className="edrv-wsf-sub">工作区：{workspaceTitle}</div>
        <div className="edrv-wsf-list" role="list" aria-label="工作区文件夹">
          {folders.map((folder) => (
            <div className="edrv-wsf-row" role="listitem" key={folder.path}>
              <span className="edrv-wsf-icon" aria-hidden="true"><FolderGlyph /></span>
              <div className="edrv-wsf-main">
                <div className="edrv-wsf-name-row">
                  <span className="edrv-wsf-name" title={folder.path}>{folder.name}</span>
                  {folder.main && folders.length > 1 ? <span className="edrv-wsf-tag">主目录</span> : null}
                  {folder.unavailable
                    ? <span className="edrv-wsf-tag edrv-wsf-tag-warn" title="这个文件夹不存在，或者不是文件夹">不可用</span>
                    : null}
                </div>
                <div className="edrv-wsf-path" title={folder.path}>{folder.path}</div>
              </div>
              <div className="edrv-wsf-actions">
                {!folder.main ? (
                  <button
                    type="button"
                    className="edrv-pill edrv-pill-ghost"
                    title={folder.unavailable ? '不可用的文件夹不能设为主目录' : '新会话将从该文件夹启动'}
                    disabled={busy || picking || folder.unavailable}
                    onClick={() => makeMain(folder.path)}
                  >设为主目录</button>
                ) : null}
                <button
                  type="button"
                  className="edrv-pill edrv-pill-ghost"
                  aria-label={'从工作区移除 ' + folder.name}
                  title={folders.length <= 1 ? '工作区至少需要保留一个文件夹' : '仅从工作区移除，不会删除磁盘文件'}
                  disabled={busy || picking || folders.length <= 1}
                  onClick={() => removePath(folder.path)}
                >移除</button>
              </div>
            </div>
          ))}
        </div>
        <div className="edrv-wsf-add-area">
          <button
            type="button"
            className="edrv-wsf-add-btn"
            disabled={busy || picking || !canEdit}
            onClick={() => { void startAdd() }}
          >
            <span aria-hidden="true">＋</span> 添加文件夹…
          </button>
          {manualOpen ? (
            <div className="edrv-wsf-add-row">
              <input
                className="edrv-wsf-input"
                type="text"
                autoFocus
                spellCheck={false}
                placeholder="输入文件夹的绝对路径"
                aria-label="要添加的文件夹绝对路径"
                value={manualPath}
                disabled={busy || picking}
                onChange={(event) => setManualPath(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  submitManual()
                }}
              />
              <button
                type="button"
                className="edrv-pill edrv-pill-ghost"
                disabled={busy || picking || !manualPath.trim()}
                onClick={submitManual}
              >添加</button>
            </div>
          ) : null}
        </div>
        {error ? <div className="edrv-wsf-error" role="alert">{error}</div> : null}
        {notice ? <div className="edrv-wsf-notice" role="status">{notice}</div> : null}
        <p className="edrv-wsf-hint">
          文件夹修改会应用到该工作区的全部会话：已有会话从下一轮开始可以使用新文件夹，新会话从主目录启动。
          {cwd ? <><br />当前会话目录：{cwd}（不会随工作区文件夹修改而改变）</> : null}
        </p>
      </>
    )
  }

  return (
    <ModalShell onClose={onClose} width="min(640px, calc(100vw - 40px))">
      <div className="edrv-wsf">
        <h3>{title}</h3>
        {content}
        {footer}
      </div>
    </ModalShell>
  )
}
