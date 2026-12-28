/**
 * dsh-cursorlike client — 把 DSH 官方的「本轮改动」打开动作收进 DeepSeek Harness Code 工作台。
 *
 * DSH 0.4 对话里的改动卡（ChangedFiles）点击时会调用
 * sidebarRight.openResource('dsh-resource://changes-review/session/<sessionId>/<seq>/<turn>',
 * { params: { index } })，默认在官方右侧栏打开「第 N 轮改动」审查页。DeepSeek Harness Code 已经把
 * 待审 / 累计差异放在中间编辑器里，这里把这条资源地址改为直接打开对应文件的累计差异；
 * 摘要取不到时退回待审列表首项，再失败才交还原实现。官方改动卡的点击另挂一层 DOM
 * 兜底（从 aria-describedby 的隐藏路径节点读绝对路径），openResource 补丁不生效时也能用。
 *
 * 对话里的单文件入口（`fileMention` 按钮、工具行 `fileLink` / `fileTargetLink`、
 * produced/presented 卡片）原本会被 dsh-vscode-bridge 在 document 捕获阶段转发到
 * VS Code 编辑器；这里在 window 捕获阶段先接管，统一打开 DeepSeek Harness Code 的中间编辑器，
 * 与「本轮改动」卡片保持同一套体验。
 */
import { openDiffView } from './events.js'
import { log } from './log.js'
import { rpc } from './rpc.js'
import { sessionFilesOf } from './state/sessionFiles.js'
import type { SidebarRightServiceLike } from './officialSidebar.js'

/** `dsh-resource://changes-review/session/<sessionId>/<seq>/<turn>` 的 resource 前缀。 */
const CHANGES_REVIEW_PREFIX = 'dsh-resource://changes-review/session/'

/** 一条官方本轮改动审查地址里携带的坐标。 */
export interface ChangesReviewCoordinates {
  sessionId: string
  seq: number
  turn: number
}

/**
 * 解析官方改动审查地址。
 * @param address 资源地址
 * @returns 坐标；其它地址或畸形地址返回 undefined
 */
export function parseChangesReviewAddress(address: unknown): ChangesReviewCoordinates | undefined {
  if (typeof address !== 'string' || !address.startsWith(CHANGES_REVIEW_PREFIX)) return undefined
  const parts = address.slice(CHANGES_REVIEW_PREFIX.length).split('/')
  if (parts.length !== 3) return undefined
  const [rawSession, rawSeq, rawTurn] = parts
  if (!rawSession || !/^\d+$/.test(rawSeq!) || !/^[1-9]\d*$/.test(rawTurn!)) return undefined
  try {
    return { sessionId: decodeURIComponent(rawSession), seq: Number(rawSeq), turn: Number(rawTurn) }
  } catch {
    return undefined
  }
}

/**
 * 把 workspace/changes 摘要中的路径（相对 cwd 或绝对路径）解析成编辑器可打开的路径。
 * @param cwd 摘要记录的工作目录
 * @param path 摘要中的文件路径
 * @returns 绝对路径；无可用路径时 undefined
 */
export function resolveWorkspaceFile(cwd: unknown, path: unknown): string | undefined {
  if (typeof path !== 'string' || path === '') return undefined
  const normalized = path.replace(/\\/g, '/')
  if (normalized.startsWith('/') || normalized.startsWith('//') || /^[A-Za-z]:\//.test(normalized)) return path
  if (typeof cwd !== 'string' || cwd === '') return undefined
  return cwd.replace(/[\\/]+$/, '').replace(/\\/g, '/') + '/' + normalized.replace(/^\.\//, '')
}

/**
 * 从 openResource 的 params 中读取要打开的文件索引，无效值按 0 处理。
 * @param options openResource 的第二个参数
 * @returns 非负安全整数索引
 */
export function changesReviewIndex(options: unknown): number {
  const params = (options as { params?: { index?: unknown } } | undefined)?.params
  const index = params?.index
  return typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 ? index : 0
}

/**
 * 取本轮摘要里第 index 个文件的绝对路径。
 * @param sessionId 会话 id
 * @param seq workspace/changes 事件序号
 * @param index 摘要 files 数组中的原始索引
 * @returns 文件路径；读取失败或摘要已过期时 undefined
 */
async function summaryFilePath(sessionId: string, seq: number, index: number): Promise<string | undefined> {
  if (typeof document === 'undefined' || typeof fetch !== 'function') return undefined
  try {
    const url = new URL('api/changes.summary', document.baseURI)
    url.searchParams.set('sessionId', sessionId)
    url.searchParams.set('seq', String(seq))
    const response = await fetch(url, { credentials: 'same-origin' })
    if (!response.ok) return undefined
    const value = await response.json() as { cwd?: unknown; files?: unknown }
    const files = Array.isArray(value?.files) ? value.files : []
    if (files.length === 0) return undefined
    const picked = files[index >= 0 && index < files.length ? index : 0] as { path?: unknown } | undefined
    return resolveWorkspaceFile(value?.cwd, picked?.path)
  } catch {
    return undefined
  }
}

/**
 * 回退到 DeepSeek Harness Code 的待审列表第一项（覆盖 Host 已不提供摘要的情况）。
 * @param sessionId 会话 id
 * @returns 待审文件绝对路径；没有待审项时 undefined
 */
async function pendingFilePath(sessionId: string): Promise<string | undefined> {
  try {
    const [review, legacy] = await Promise.all([
      rpc('edrv.review.list', { sessionId }),
      rpc('edrv.list', { sessionId }),
    ])
    const page = review.ok ? review.page : null
    const records = legacy.ok ? legacy.records : []
    return sessionFilesOf(records, page).rows[0]?.path
  } catch {
    return undefined
  }
}

/**
 * 官方改动卡点击时，从 aria-describedby 指向的隐藏节点读取绝对路径。
 * @param target 点击目标
 * @returns 绝对路径；不是带路径描述的改动卡按钮时 undefined
 */
function changedFilePathFromClick(target: EventTarget | null): string | undefined {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return undefined
  const card = target.closest('[data-changed-files]')
  if (!card) return undefined
  const button = target.closest('button')
  if (!button || !card.contains(button)) return undefined
  // 折叠/展开按钮不属于文件行。
  if (button.hasAttribute('aria-expanded')) return undefined
  // 多文件卡片的头部按钮没有路径描述（官方语义：打开第 0 个文件）；从本卡
  // 第一行读取路径，保证 DOM 兜底也覆盖“头部点击”这一入口。
  let describedBy = button.getAttribute('aria-describedby')
  if (!describedBy) {
    if (button !== card.querySelector('button')) return undefined
    describedBy = card.querySelector('button[aria-describedby]')?.getAttribute('aria-describedby') ?? null
    if (!describedBy) return undefined
  }
  for (const id of describedBy.split(/\s+/)) {
    if (!id) continue
    const described = document.getElementById(id)?.textContent?.trim()
    if (described) return described
  }
  return undefined
}

/** 对话里单文件入口按钮的稳定选择器（与 dsh-vscode-bridge 识别范围一致）。 */
const FILE_ENTRY_SELECTOR = [
  'button[class*="fileMention"]',
  '[data-produced-files-row] button[title]',
  '[data-presented-file] button[title]',
  '[data-tool] button[class*="fileLink"]',
  '[data-tool] button[class*="fileTargetLink"]',
].join(', ')

/** 文件入口按钮所需的最小结构面。 */
export interface FileEntryButtonLike {
  getAttribute(name: string): string | null
  textContent?: string | null
}

/**
 * 从单个文件入口按钮解析路径（title 优先；其次 aria-label 引号内路径；最后纯文本）。
 * 与 dsh-vscode-bridge 的解析规则一致，避免漏掉只有本地化 aria-label 的按钮。
 * @param button 文件入口按钮
 * @returns 路径；宿主原生菜单按钮/无法判断时返回 undefined
 */
export function resolveFileEntryPath(button: FileEntryButtonLike | null): string | undefined {
  if (button === null || typeof button.getAttribute !== 'function') return undefined
  if (button.getAttribute('aria-haspopup') !== null) return undefined
  const title = (button.getAttribute('title') ?? '').trim()
  if (title !== '') return title
  const label = (button.getAttribute('aria-label') ?? '').trim()
  if (label !== '') {
    const match = label.match(/[`"'\u2018\u2019\u201c\u201d]([^`"'\u2018\u2019\u201c\u201d]+)[`"'\u2018\u2019\u201c\u201d]/)
    if (match !== null) return match[1]?.trim() || undefined
    if (/\s/.test(label)) return undefined
    return label
  }
  const text = typeof button.textContent === 'string' ? button.textContent.trim() : ''
  return text === '' ? undefined : text
}

/**
 * 单文件入口点击解析：返回按钮路径。
 * @param target 点击目标
 * @returns 可打开的文件路径；不是单文件入口时 undefined
 */
function fileEntryPathFromClick(target: EventTarget | null): string | undefined {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return undefined
  const button = target.closest(FILE_ENTRY_SELECTOR)
  if (!button) return undefined
  return resolveFileEntryPath(button as Element & FileEntryButtonLike)
}

/** 接管选项。 */
export interface OfficialChangesRedirectOptions {
  service: SidebarRightServiceLike
  /** 当前界面会话 id；只接管该会话的改动页，其它会话保持官方行为。 */
  currentSessionId: () => unknown
  /** 打开文件差异；缺省走 DeepSeek Harness Code 的 openDiffView。 */
  openDiff?: (path: string) => void
  /** 诊断日志。 */
  logger?: (message: string) => void
}

/**
 * 安装官方 changes-review 接管：openResource 补丁 + 官方改动卡 DOM 点击兜底。
 * @param options 装配参数
 * @returns 卸载器（恢复原 openResource、移除 DOM 监听）
 */
export function installOfficialChangesRedirect(options: OfficialChangesRedirectOptions): () => void {
  const { service } = options
  const openDiff = options.openDiff ?? openDiffView
  const logger = options.logger ?? ((message: string) => log.info(message))
  const original = service.openResource
  let restoreService: (() => void) | undefined

  if (typeof original === 'function') {
    const hadOwn = Object.prototype.hasOwnProperty.call(service, 'openResource')
    const patched = function (this: unknown, address: string, openOptions?: { params?: unknown; kind?: string }): void {
      try {
        const coords = parseChangesReviewAddress(address)
        if (coords !== undefined && String(options.currentSessionId() ?? '') === coords.sessionId) {
          const index = changesReviewIndex(openOptions)
          void (async () => {
            const path = (await summaryFilePath(coords.sessionId, coords.seq, index))
              ?? (await pendingFilePath(coords.sessionId))
            if (path !== undefined) {
              try {
                openDiff(path)
                return
              } catch (error) {
                logger('打开 DeepSeek Harness Code 差异失败，回落官方改动页: ' + String(error))
              }
            }
            try { original.call(service, address, openOptions) } catch { /* 宿主已卸下该能力 */ }
          })()
          return
        }
      } catch (error) {
        logger('解析官方改动地址失败，回落官方改动页: ' + String(error))
      }
      original.call(service, address, openOptions)
    }
    try {
      service.openResource = patched
      if (service.openResource !== patched) {
        Object.defineProperty(service, 'openResource', { value: patched, configurable: true, writable: true })
      }
    } catch (error) {
      logger('无法包装 sidebarRight.openResource（由点击兜底接管）: ' + String(error))
    }
    if (service.openResource === patched) {
      logger('已接管 DSH 官方改动页：点击后在 DeepSeek Harness Code 中间编辑器显示累计差异')
      restoreService = () => {
        if (service.openResource !== patched) return
        if (hadOwn) {
          service.openResource = original
          return
        }
        try {
          delete (service as { openResource?: unknown }).openResource
        } catch {
          service.openResource = original
        }
      }
    }
  }

  const onCapture = (event: MouseEvent): void => {
    if (event.defaultPrevented) return
    try {
      const entryPath = fileEntryPathFromClick(event.target)
      const path = entryPath ?? changedFilePathFromClick(event.target)
      if (path === undefined) return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation?.()
      openDiff(path)
    } catch (error) {
      logger('官方文件入口点击接管失败: ' + String(error))
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('click', onCapture, true)
  }
  return () => {
    restoreService?.()
    if (typeof window !== 'undefined') window.removeEventListener('click', onCapture, true)
  }
}
