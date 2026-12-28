/**
 * dsh-vscode-mode client — DSH 工作区文件夹（environment resources）管理桥。
 *
 * DSH 0.4 把工作区的文件夹存进其 default environment 的 resources
 * （至少一个，首项为主目录）。客户端 workspaces 服务提供实时快照与
 * updateEnvironment，这里的纯函数负责定位当前会话的工作区、校验输入、
 * 生成新列表与提示文案；UI 直接订阅快照并按操作写回。
 *
 * 这些变更作用于整个工作区的会话（已有会话下一轮生效），不改当前会话的 cwd。
 * 本模块不依赖 React/DOM，可 Node 单测。
 */

/** 工作区目录资源（DSH environment resources 的目录类型）。 */
export interface WorkspaceDirectoryResource {
  kind: 'dir'
  path: string
}

/** 客户端工作区快照里本插件需要的最小行形状。 */
export interface WorkspaceSummary {
  workspaceId: string
  defaultEnvironmentId: string
  path?: string
  title?: string
  sessionIds?: readonly string[]
}

/** 客户端环境快照里本插件需要的最小形状。 */
export interface EnvironmentSummary {
  environmentId: string
  resources?: readonly WorkspaceDirectoryResource[]
}

/** 工作区列表快照（只列出本插件需要的字段）。 */
export interface WorkspaceListSnapshot {
  items?: readonly WorkspaceSummary[]
  phase?: string
  state?: string
}

/** 可订阅快照源（与 DSH client store 形状一致）。 */
export interface SnapshotSource<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

/** 通过官方客户端 workspaces / uiWorkspace 服务管理当前工作区的文件夹。 */
export interface WorkspaceFoldersBridge {
  list: SnapshotSource<WorkspaceListSnapshot>
  environments: SnapshotSource<readonly EnvironmentSummary[]>
  unavailable?: SnapshotSource<ReadonlySet<string>>
  updateEnvironment(environmentId: string, resources: readonly WorkspaceDirectoryResource[]): Promise<unknown>
  checkResources?(resources: readonly WorkspaceDirectoryResource[]): Promise<unknown>
  pickDirectory?(): Promise<string | null>
  pickerKind?: string
  /** 目录变更后让当前空白草稿会话跟随新主目录（DSH 官方编辑工作区同款收尾）。 */
  realignBlank?(workspaceId: string): void
}

/** 添加文件夹时的输入错误原因。 */
export type WorkspaceFolderAddError = 'empty' | 'not-absolute' | 'duplicate'

/** 添加文件夹的纯函数结果。 */
export type AppendWorkspaceFolderResult =
  | { ok: true; resources: WorkspaceDirectoryResource[] }
  | { ok: false; reason: WorkspaceFolderAddError }

/** 一个用于展示的工作区文件夹行。 */
export interface WorkspaceFolderRow {
  path: string
  name: string
  main: boolean
  unavailable: boolean
}

/**
 * 路径归一（比较用）：去首尾空白、反斜杠转 '/'、去末尾斜杠；保留根。
 * @param path 原始路径
 * @returns 比较用路径
 */
export function normalizeWorkspaceFolder(path: unknown): string {
  const text = String(path ?? '').trim().replace(/\\/g, '/')
  if (!text) return ''
  if (text === '/') return '/'
  const stripped = text.replace(/\/+$/, '')
  return stripped || (text.startsWith('/') ? '/' : '')
}

/**
 * 是否为全限定（绝对）文件夹路径：POSIX/UNC 根或 Windows 盘符。
 * @param raw 用户输入
 * @returns 是否绝对路径
 */
export function isAbsoluteWorkspaceFolder(raw: unknown): boolean {
  const text = String(raw ?? '').trim().replace(/\\/g, '/')
  return text.startsWith('/') || /^[A-Za-z]:\//.test(text)
}

/**
 * 取路径的文件名段（展示用；根路径返回自身）。
 * @param path 原始路径
 * @returns 名称段
 */
export function workspaceFolderName(path: unknown): string {
  const text = normalizeWorkspaceFolder(path)
  if (!text) return ''
  if (text === '/') return '/'
  const parts = text.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? text
}

/**
 * 从工作区列表里找当前会话所属的工作区。
 * 优先 sessionIds，其次当前 cwd 等于工作区主目录，最后按环境目录归属匹配（取最具体的一层）。
 * @param items 工作区快照 items
 * @param sessionId 当前会话 id
 * @param cwd 当前会话目录（可空）
 * @param environments 环境快照（可选）
 * @returns 匹配的工作区；没有返回 undefined
 */
export function findSessionWorkspace(
  items: readonly WorkspaceSummary[] | undefined,
  sessionId: string | undefined,
  cwd: string | null | undefined,
  environments?: readonly EnvironmentSummary[],
): WorkspaceSummary | undefined {
  if (!Array.isArray(items) || !items.length) return undefined
  const sid = typeof sessionId === 'string' ? sessionId : ''
  if (sid) {
    const owned = items.find((item) => Array.isArray(item.sessionIds) && item.sessionIds.includes(sid))
    if (owned) return owned
  }
  const current = normalizeWorkspaceFolder(cwd)
  if (!current) return undefined
  const byMain = items.find((item) => normalizeWorkspaceFolder(item.path) === current)
  if (byMain) return byMain
  if (!Array.isArray(environments) || !environments.length) return undefined
  let best: WorkspaceSummary | undefined
  let bestLength = -1
  for (const item of items) {
    const env = environmentOf(environments, item)
    for (const resource of env?.resources ?? []) {
      const dir = normalizeWorkspaceFolder(resource.path)
      if (!dir) continue
      if (current !== dir && !current.startsWith(dir + '/')) continue
      if (dir.length > bestLength) {
        best = item
        bestLength = dir.length
      }
    }
  }
  return best
}

/**
 * 取找某个工作区对应的环境快照。
 * @param environments 环境快照
 * @param workspace 工作区
 * @returns 环境；未加载到返回 undefined
 */
export function environmentOf(
  environments: readonly EnvironmentSummary[] | undefined,
  workspace: WorkspaceSummary | undefined,
): EnvironmentSummary | undefined {
  const id = workspace?.defaultEnvironmentId
  if (!id || !Array.isArray(environments)) return undefined
  return environments.find((env) => env.environmentId === id)
}

/**
 * 生成要展示的文件夹行（主目录 = 首项）。
 * @param resources 环境 resources
 * @param unavailable 最新可用性检查标为不可用的路径集合
 * @returns 展示行
 */
export function workspaceFolderRows(
  resources: readonly WorkspaceDirectoryResource[] | undefined,
  unavailable?: ReadonlySet<string>,
): WorkspaceFolderRow[] {
  const list = Array.isArray(resources) ? resources : []
  const missing = new Set(Array.from(unavailable ?? [], (path) => normalizeWorkspaceFolder(path)))
  return list.map((resource, index) => ({
    path: resource.path,
    name: workspaceFolderName(resource.path),
    main: index === 0,
    unavailable: missing.has(normalizeWorkspaceFolder(resource.path)),
  }))
}

/**
 * 追加一个文件夹到资源列表（纯函数）。
 * @param resources 现有资源
 * @param rawPath 用户输入或选择器返回的路径
 * @returns 新资源列表或失败原因
 */
export function appendWorkspaceFolder(
  resources: readonly WorkspaceDirectoryResource[],
  rawPath: unknown,
): AppendWorkspaceFolderResult {
  const text = String(rawPath ?? '').trim().replace(/\\/g, '/')
  if (!text) return { ok: false, reason: 'empty' }
  if (!isAbsoluteWorkspaceFolder(text)) return { ok: false, reason: 'not-absolute' }
  const normalized = normalizeWorkspaceFolder(text)
  if (resources.some((resource) => normalizeWorkspaceFolder(resource.path) === normalized)) {
    return { ok: false, reason: 'duplicate' }
  }
  return { ok: true, resources: [...resources, { kind: 'dir', path: text }] }
}

/**
 * 从资源列表移除一个文件夹（纯函数）。不允许移除最后一个。
 * @param resources 现有资源
 * @param path 待移除路径
 * @returns 新资源列表；未找到或只剩一个时返回 null
 */
export function removeWorkspaceFolder(
  resources: readonly WorkspaceDirectoryResource[],
  path: unknown,
): WorkspaceDirectoryResource[] | null {
  const target = normalizeWorkspaceFolder(path)
  const next = resources.filter((resource) => normalizeWorkspaceFolder(resource.path) !== target)
  return next.length === resources.length || next.length === 0 ? null : next
}

/**
 * 把一个文件夹移到首位（设为主目录）。
 * @param resources 现有资源
 * @param path 目标路径
 * @returns 新资源列表；不存在或本就在首位时返回 null
 */
export function makeMainWorkspaceFolder(
  resources: readonly WorkspaceDirectoryResource[],
  path: unknown,
): WorkspaceDirectoryResource[] | null {
  const target = normalizeWorkspaceFolder(path)
  const index = resources.findIndex((resource) => normalizeWorkspaceFolder(resource.path) === target)
  if (index <= 0) return null
  const chosen = resources[index]
  if (!chosen) return null
  return [chosen, ...resources.slice(0, index), ...resources.slice(index + 1)]
}

/**
 * 添加输入校验失败的文案。
 * @param reason 失败原因
 * @returns 文案
 */
export function workspaceFolderAddErrorText(reason: WorkspaceFolderAddError): string {
  if (reason === 'empty') return '请输入要添加的文件夹路径'
  if (reason === 'not-absolute') return '请输入绝对路径（例如 /home/you/project）'
  return '这个文件夹已经在该工作区中了'
}

/**
 * 将 Host 的写失败异常翻译成可读文案（识别 DSH 的错误码）。
 * @param error 捕获到的异常
 * @returns 文案
 */
export function workspaceFolderErrorText(error: unknown): string {
  const record = error && typeof error === 'object' ? error as Record<string, unknown> : undefined
  const rpc = record?.rpcError && typeof record.rpcError === 'object' ? record.rpcError as Record<string, unknown> : undefined
  const code = typeof rpc?.code === 'string' ? rpc.code
    : typeof record?.code === 'string' ? record.code
      : ''
  const message = error instanceof Error ? error.message
    : typeof rpc?.message === 'string' ? rpc.message
      : typeof record?.message === 'string' ? record.message
        : String(error ?? '')
  if (code === 'workspace/environment-resources-invalid' || message.includes('workspace/environment-resources-invalid')) {
    return '保存失败：有文件夹不存在、不是文件夹或重复，请检查后重试。'
  }
  if (code === 'workspace/environment-not-found' || message.includes('workspace/environment-not-found')) {
    return '保存失败：这个工作区已经不存在了，请关闭后重试。'
  }
  return '保存失败：' + (message || '未知错误')
}

/**
 * 读取 Host 注入的目录选择器后端类型。
 * @param value `__DSH_DIRECTORY_PICKER_BACKEND__` 的原始值
 * @returns 'native' / 'browse' / 其他字符串 / undefined
 */
export function pickerBackendKindOf(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined
  const kind = (value as { kind?: unknown }).kind
  return typeof kind === 'string' ? kind : undefined
}

/**
 * 构造工作区文件夹管理桥（探测官方客户端服务，缺失能力时返回 undefined）。
 * @param workspaces 客户端 workspaces 服务（可空）
 * @param pickDirectory 打开目录选择器的回调（可空；调用时才解析 uiWorkspace）
 * @param pickerKind 目录选择器后端类型（可空）
 * @param realignBlank 目录变更后的空白会话对齐回调（可空）
 * @returns 桥对象；服务能力不满足时 undefined
 */
export function createWorkspaceFoldersBridge(
  workspaces: unknown,
  pickDirectory?: (() => Promise<string | null>) | null,
  pickerKind?: string | null,
  realignBlank?: ((workspaceId: string) => void) | null,
): WorkspaceFoldersBridge | undefined {
  if (!workspaces || typeof workspaces !== 'object') return undefined
  const service = workspaces as Record<string, unknown>
  const list = service.list as SnapshotSource<WorkspaceListSnapshot> | undefined
  const environments = service.environments as SnapshotSource<readonly EnvironmentSummary[]> | undefined
  if (!list || typeof list.getSnapshot !== 'function' || typeof list.subscribe !== 'function') return undefined
  if (!environments || typeof environments.getSnapshot !== 'function' || typeof environments.subscribe !== 'function') return undefined
  if (typeof service.updateEnvironment !== 'function') return undefined
  const source = <T>(input: SnapshotSource<T>): SnapshotSource<T> => ({
    getSnapshot: () => input.getSnapshot(),
    subscribe: (listener) => input.subscribe(listener),
  })
  const unavailable = service.unavailableDirectories as SnapshotSource<ReadonlySet<string>> | undefined
  const checkResources = typeof service.checkResources === 'function'
    ? (service.checkResources as (resources: readonly WorkspaceDirectoryResource[]) => Promise<unknown>).bind(service)
    : undefined
  return {
    list: source(list),
    environments: source(environments),
    unavailable: unavailable && typeof unavailable.getSnapshot === 'function' && typeof unavailable.subscribe === 'function'
      ? source(unavailable)
      : undefined,
    updateEnvironment: (service.updateEnvironment as (
      environmentId: string,
      resources: readonly WorkspaceDirectoryResource[],
    ) => Promise<unknown>).bind(service),
    checkResources,
    pickDirectory: typeof pickDirectory === 'function' ? pickDirectory : undefined,
    pickerKind: typeof pickerKind === 'string' && pickerKind ? pickerKind : undefined,
    realignBlank: typeof realignBlank === 'function' ? realignBlank : undefined,
  }
}
