/**
 * Resolve the main directory of each registered DSH Workspace.
 *
 * DSH 0.4 moved a Workspace's directory out of `workspace.path` and into the
 * default environment. Older releases still expose `path`, so both shapes are
 * accepted here and callers never need to know which Host generation is live.
 */
import type { Ctx } from './store.js'

/** One registered workspace reduced to the directory and title used by this plugin. */
export interface RegisteredWorkspace {
  path: string
  title?: string
}

interface WorkspaceRecord {
  path?: unknown
  title?: unknown
  defaultEnvironmentId?: unknown
}

interface WorkspaceRegistryLike {
  list?: () => unknown
  environments?: {
    mainDirectory?: (id: string) => unknown
  }
}

/**
 * List registered workspaces with a non-empty main directory.
 * @param ctx Host context (workspaceRegistry is probed optionally).
 * @returns Workspace directories in registry order, with titles when present.
 */
export function workspaceList(ctx: Ctx): RegisteredWorkspace[] {
  const registry = ctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
  if (!registry || typeof registry.list !== 'function') return []
  const records = registry.list()
  if (!Array.isArray(records)) return []
  const environments = registry.environments
  const out: RegisteredWorkspace[] = []
  for (const raw of records as WorkspaceRecord[]) {
    if (!raw || typeof raw !== 'object') continue
    let path = typeof raw.path === 'string' && raw.path ? raw.path : undefined
    if (!path && typeof environments?.mainDirectory === 'function') {
      const id = raw.defaultEnvironmentId
      if (typeof id === 'string' && id) {
        try {
          const main = environments.mainDirectory(id)
          if (typeof main === 'string' && main) path = main
        } catch {
          // A workspace whose environment is mid-removal is simply skipped.
        }
      }
    }
    if (!path) continue
    out.push({ path, ...(typeof raw.title === 'string' ? { title: raw.title } : {}) })
  }
  return out
}
