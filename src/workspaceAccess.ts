/**
 * dsh-vscode-mode host — 多根工作区的可写目录边界。
 *
 * DSH 会话的 workspace-write 边界 = 会话当前目录 + session-environment 注册的
 * 附加可写根（来自工作区的 environment resources）。GUI 侧资源管理器展示工作区
 * 文件夹的完整列表，因此文件操作的边界除 sandboxPolicy 给出的根外，还包含当前
 * 会话所属 DSH 工作区的目录（即使用户刚改过工作区，会话尚未在下一轮拿到 grant）。
 */
import type { Ctx, Session } from './store.js'
import { cwdOfSession, policyOf } from './store.js'

/**
 * 当前会话所属 DSH 工作区的目录列表（environment resources）。
 * @param ctx 宿主上下文
 * @param session 会话（可为空）
 * @returns 物理目录绝对路径数组（无可写/未就绪时为空数组）
 */
export function workspaceDirectories(ctx: Ctx, session: Session | undefined): string[] {
  if (!session) return []
  try {
    const registry = ctx?.get?.('workspaceRegistry')
    if (!registry || typeof registry !== 'object') return []
    const resolve = (registry as { resolveBySession?: (id: string) => unknown }).resolveBySession
    const workspace = typeof resolve === 'function' ? resolve.call(registry, session.id) as { defaultEnvironmentId?: unknown } | undefined : undefined
    const environmentId = workspace?.defaultEnvironmentId
    const environmentStore = (registry as { environments?: { get?: (id: string) => unknown } }).environments
    const environment = typeof environmentId === 'string' && environmentStore && typeof environmentStore.get === 'function'
      ? environmentStore.get.call(environmentStore, environmentId) as { resources?: unknown }
      : undefined
    const resources = Array.isArray(environment?.resources) ? environment.resources as Array<{ kind?: unknown; path?: unknown }> : []
    return resources
      .filter((resource) => resource && resource.kind === 'dir' && typeof resource.path === 'string' && resource.path)
      .map((resource) => String(resource.path))
  } catch {
    return []
  }
}

/**
 * 当前会话的可写根：sandbox policy 的根 + 附加可写根 + DSH 工作区目录。
 * @param ctx 宿主上下文
 * @param session 会话（可为空）
 * @returns 去重后的根路径
 */
export function writableRootPaths(ctx: Ctx, session: Session | undefined): string[] {
  const roots: string[] = []
  try {
    const policy = policyOf(ctx, session)
    if (typeof policy?.workspaceRoot === 'string' && policy.workspaceRoot) roots.push(policy.workspaceRoot)
    for (const root of policy?.additionalWritableRoots ?? []) {
      if (typeof root === 'string' && root) roots.push(root)
    }
  } catch {
    // policy 不可用（旧版 DSH）：退化为仅依赖工作区目录列表。
  }
  if (!roots.length) {
    // 旧版 DSH 没有 sandboxPolicy（或暂时解析失败）：至少保留会话目录的旧行为。
    const cwd = cwdOfSession(ctx, session)
    if (cwd) roots.push(cwd)
  }
  for (const dir of workspaceDirectories(ctx, session)) roots.push(dir)
  return Array.from(new Set(roots))
}

/**
 * 目标是否位于当前会话的可写根内。
 * @param ctx 宿主上下文
 * @param session 会话
 * @param target 已解析的目标（fs.resolve 结果）
 * @param fs DSH fs 服务
 * @returns 是否允许
 */
export async function isWithinWritableRoots(ctx: Ctx, session: Session | undefined, target: unknown, fs: any): Promise<boolean> {
  for (const root of writableRootPaths(ctx, session)) {
    try {
      const rootTarget = await fs.resolve(root, {})
      if (fs.contains(rootTarget, target)) return true
    } catch {
      // 不可用的根跳过；其余根继续判定。
    }
  }
  return false
}

/**
 * 目标是否恰好是某个工作区目录根（用于禁止在资源管理器里重命名/删除/移动根）。
 * @param ctx 宿主上下文
 * @param session 会话
 * @param target 已解析的目标
 * @param fs DSH fs 服务
 * @returns 是否是工作区根
 */
export async function isWorkspaceDirectoryRoot(ctx: Ctx, session: Session | undefined, target: unknown, fs: any): Promise<boolean> {
  for (const dir of workspaceDirectories(ctx, session)) {
    try {
      const rootTarget = await fs.resolve(dir, {})
      if (fs.contains(rootTarget, target) && fs.contains(target, rootTarget)) return true
    } catch {
      // 无法解析的目录不可能是目标根。
    }
  }
  return false
}
