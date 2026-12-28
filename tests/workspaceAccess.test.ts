/**
 * 多根工作区的宿主可写边界与绝对目录条目测试。
 */
import { describe, expect, it } from 'vitest'
import {
  isWithinWritableRoots, isWorkspaceDirectoryRoot, workspaceDirectories, writableRootPaths,
} from '../src/workspaceAccess.js'
import { toAbsoluteTreeEntries } from '../src/tree.js'

const session = { id: 's1', header: { cwd: '/cwd' } } as any
const registry = {
  resolveBySession: (id: string) => (id === 's1' ? { defaultEnvironmentId: 'e1' } : undefined),
  environments: {
    get: (id: string) => (id === 'e1'
      ? { resources: [
        { kind: 'dir', path: '/extra' },
        { kind: 'file', path: '/ignored' },
        { kind: 'dir', path: '/extra2' },
      ] }
      : undefined),
  },
}
const policy = { resolve: () => ({ mode: 'workspace-write', workspaceRoot: '/cwd', additionalWritableRoots: ['/granted'] }) }

/** @param services 服务名 → 值 @returns 最小宿主上下文 */
function ctxOf(services: Record<string, unknown>): any {
  return { get: (name: string) => services[name] }
}

/** @returns 仅做路径前缀判断的 fs 服务桩 */
function fakeFs(): any {
  /** @param value 目标或字符串路径 @returns 字符串路径 */
  const pathOf = (value: any): string | undefined => (typeof value === 'string' ? value : value?.path)
  return {
    resolve: async (path: string) => ({ path }),
    contains: (root: any, target: any) => {
      const r = pathOf(root)
      const t = pathOf(target)
      return Boolean(r && t) && (t === r || t.startsWith(r + '/'))
    },
  }
}

describe('workspaceAccess', () => {
  it('读取当前会话工作区的目录资源', () => {
    const ctx = ctxOf({ workspaceRegistry: registry })
    expect(workspaceDirectories(ctx, session)).toEqual(['/extra', '/extra2'])
    expect(workspaceDirectories(ctx, undefined)).toEqual([])
    expect(workspaceDirectories(ctx, { id: 'other' } as any)).toEqual([])
  })

  it('可写根 = sandbox 根 + 附加根 + 工作区目录；无 sandbox 时回退会话 cwd', () => {
    expect(writableRootPaths(ctxOf({ sandboxPolicy: policy, workspaceRegistry: registry }), session))
      .toEqual(['/cwd', '/granted', '/extra', '/extra2'])
    expect(writableRootPaths(ctxOf({}), session)).toEqual(['/cwd'])
  })

  it('边界判断覆盖所有工作区根，且能区分根目录本身', async () => {
    const ctx = ctxOf({ sandboxPolicy: policy, workspaceRegistry: registry })
    const fs = fakeFs()
    await expect(isWithinWritableRoots(ctx, session, '/extra/dir/file.ts', fs)).resolves.toBe(true)
    await expect(isWithinWritableRoots(ctx, session, '/granted/tmp.txt', fs)).resolves.toBe(true)
    await expect(isWithinWritableRoots(ctx, session, '/elsewhere/file.ts', fs)).resolves.toBe(false)
    await expect(isWorkspaceDirectoryRoot(ctx, session, '/extra', fs)).resolves.toBe(true)
    await expect(isWorkspaceDirectoryRoot(ctx, session, '/extra/dir', fs)).resolves.toBe(false)
  })
})

describe('toAbsoluteTreeEntries', () => {
  it('返回绝对路径条目并按目录优先/名称排序', () => {
    const entries = toAbsoluteTreeEntries('/work/app/', [
      { name: 'b.ts', type: 'file' },
      { name: 'A', type: 'directory' },
      { name: 'a.ts', type: 'file' },
      { name: 'other', type: 'other' },
    ])
    expect(entries.map((entry) => entry.path)).toEqual([
      '/work/app/A', '/work/app/a.ts', '/work/app/b.ts', '/work/app/other',
    ])
    expect(toAbsoluteTreeEntries('/', [{ name: 'x', type: 'file' }])[0].path).toBe('/x')
  })
})
