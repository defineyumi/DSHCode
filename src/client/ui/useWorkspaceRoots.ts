/**
 * dsh-vscode-mode client — 订阅 DSH 工作区快照，得到左侧资源管理器的工作区根。
 *
 * 用官方客户端 workspaces 服务的 list / environments 快照反应式读取：
 * 在「工作区文件夹」弹窗里增删文件夹或设为主目录后，列表立即变化，
 * EditorView 重渲染并把新的 roots 注入侧栏上下文。
 */
import * as React from 'react'
import type { EnvironmentSummary, WorkspaceFoldersBridge, WorkspaceListSnapshot } from '../workspaceFolders.js'
import { deriveWorkspaceRoots, type WorkspaceRootsState } from '../workspaceTree.js'

/** 无桥/无快照时的稳定空值（useSyncExternalStore 要求 getSnapshot 返回缓存结果）。 */
const EMPTY_LIST: WorkspaceListSnapshot = { items: [] }
const EMPTY_ENVIRONMENTS: readonly EnvironmentSummary[] = []

/**
 * 订阅工作区根状态。
 * @param bridge 工作区文件夹管理桥（可空；旧版 DSH 退回会话 cwd）
 * @param sessionId 当前会话
 * @param cwd 当前会话目录（工作区数据未就绪时回退显示）
 * @returns 工作区根状态
 */
export function useWorkspaceRoots(
  bridge: WorkspaceFoldersBridge | undefined,
  sessionId: string | undefined,
  cwd: string | null | undefined,
): WorkspaceRootsState {
  const subscribeList = React.useCallback((listener: () => void) => (
    bridge ? bridge.list.subscribe(listener) : () => {}
  ), [bridge])
  const getList = React.useCallback(() => (bridge ? bridge.list.getSnapshot() : EMPTY_LIST), [bridge])
  const subscribeEnvironments = React.useCallback((listener: () => void) => (
    bridge ? bridge.environments.subscribe(listener) : () => {}
  ), [bridge])
  const getEnvironments = React.useCallback(
    () => (bridge ? bridge.environments.getSnapshot() : EMPTY_ENVIRONMENTS),
    [bridge],
  )
  const list = React.useSyncExternalStore(subscribeList, getList, getList)
  const environments = React.useSyncExternalStore(subscribeEnvironments, getEnvironments, getEnvironments)
  return React.useMemo(
    () => deriveWorkspaceRoots({
      bridge: Boolean(bridge),
      list,
      environments,
      sessionId,
      cwd,
    }),
    [bridge, list, environments, sessionId, cwd],
  )
}
