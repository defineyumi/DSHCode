/**
 * 多根工作区路径工具与多根树展平测试。
 */
import { describe, expect, it } from 'vitest'
import {
  canonicalTreeJoin, deriveWorkspaceRoots, isAbsoluteTreePath, normalizeTreePath, resolveTreePath,
  treeAncestorsOf, treeSuffixWithinRoot, workspaceRootOfTreePath,
  type WorkspaceRoot,
} from '../src/client/workspaceTree.js'
import { flattenWorkspaceTree } from '../src/client/sidebar/panels/treeWindow.js'
import { normalizeExpanded } from '../src/client/state/explorerCache.js'
import { isAbsoluteFsPath, joinRelPath, normalizeAbsolutePath, parentRelOf } from '../src/shared/fsNames.js'

const root = (path: string, name: string, main = false): WorkspaceRoot => ({ path, name, main })

describe('workspace tree path helpers', () => {
  it('归一化树路径并识别绝对路径', () => {
    expect(normalizeTreePath('/work/app/')).toBe('/work/app')
    expect(normalizeTreePath('C:\\work\\app\\')).toBe('C:/work/app')
    expect(normalizeTreePath('C:/')).toBe('C:/')
    expect(normalizeTreePath('/')).toBe('/')
    expect(normalizeTreePath('//server/share/')).toBe('//server/share')
    expect(normalizeTreePath('src/a/')).toBe('src/a')
    expect(isAbsoluteTreePath('/work')).toBe(true)
    expect(isAbsoluteTreePath('C:\\work')).toBe(true)
    expect(isAbsoluteTreePath('src/a.ts')).toBe(false)
  })

  it('把相对 cwd / 绝对路径解析到所属根，重叠根取最具体的一层', () => {
    const roots = [root('/work', 'work', true), root('/work/app', 'app')]
    expect(resolveTreePath('src/x.ts', '/work', roots)).toBe('/work/src/x.ts')
    expect(resolveTreePath('/work/app/src/x.ts', '/work', roots)).toBe('/work/app/src/x.ts')
    expect(resolveTreePath('src/x.ts', '/work/app', roots)).toBe('/work/app/src/x.ts')
    expect(resolveTreePath('/elsewhere/x.ts', '/work', roots)).toBeNull()
    expect(resolveTreePath('../x.ts', '/work', roots)).toBeNull()
    expect(resolveTreePath('C:/work/x.ts', '/work', roots)).toBeNull()
    expect(workspaceRootOfTreePath(roots, '/work/app/src/x.ts')?.name).toBe('app')
    expect(treeSuffixWithinRoot('/work/app', '/work/app/src/x.ts')).toBe('src/x.ts')
    expect(treeSuffixWithinRoot('/work/app', '/work/other/x.ts')).toBeNull()
    expect(canonicalTreeJoin('/', 'x.ts')).toBe('/x.ts')
  })

  it('计算树路径的祖先目录（含根自身）', () => {
    const roots = [root('/work', 'work'), root('/work/app', 'app')]
    expect(treeAncestorsOf('/work/app/src/x.ts', roots)).toEqual(['/work/app', '/work/app/src'])
    expect(treeAncestorsOf('/work/a.ts', [root('/work', 'work')])).toEqual(['/work'])
    expect(treeAncestorsOf('/elsewhere/a.ts', roots)).toEqual([])
  })

  it('shared fsNames 支持绝对父目录与根拼接', () => {
    expect(parentRelOf('/a/b.ts')).toBe('/a')
    expect(parentRelOf('/a.ts')).toBe('/')
    expect(parentRelOf('C:/work/a.ts')).toBe('C:/work')
    expect(parentRelOf('src/a.ts')).toBe('src')
    expect(parentRelOf('a.ts')).toBe('')
    expect(joinRelPath('/', 'x')).toBe('/x')
    expect(joinRelPath('C:/', 'x')).toBe('C:/x')
    expect(joinRelPath('/work', 'a/b.ts')).toBe('/work/a/b.ts')
    expect(isAbsoluteFsPath('/work')).toBe(true)
    expect(isAbsoluteFsPath('C:\\work')).toBe(true)
    expect(isAbsoluteFsPath('work')).toBe(false)
  })

  it('绝对路径归一化拒绝 ..、控制字符与超长段', () => {
    expect(normalizeAbsolutePath('/a/./b/')).toBe('/a/b')
    expect(normalizeAbsolutePath('C:\\work\\x')).toBe('C:/work/x')
    expect(normalizeAbsolutePath('//server/share/a')).toBe('//server/share/a')
    expect(normalizeAbsolutePath('/a/../b')).toBeNull()
    expect(normalizeAbsolutePath('/a/\u0000b')).toBeNull()
    expect(normalizeAbsolutePath('relative/path')).toBeNull()
    expect(normalizeAbsolutePath('/' + 'x'.repeat(256))).toBeNull()
  })

  it('展开缓存保留绝对路径并兼容旧的相对路径', () => {
    expect(normalizeExpanded('/a/b/')).toBe('/a/b')
    expect(normalizeExpanded('C:\\work\\')).toBe('C:/work')
    expect(normalizeExpanded('a//b/')).toBe('a/b')
    expect(normalizeExpanded('/../x')).toBeNull()
    expect(normalizeExpanded('')).toBe('')
  })
})

describe('deriveWorkspaceRoots', () => {
  it('从工作区快照推导根列表：首项为主目录，工作区标题透传', () => {
    const list = { items: [{ workspaceId: 'w1', defaultEnvironmentId: 'e1', title: '项目', sessionIds: ['s1'] }] }
    const environments = [{
      environmentId: 'e1',
      resources: [{ kind: 'dir', path: '/a/' }, { kind: 'dir', path: '/b' }, { kind: 'dir', path: '/a' }],
    }]
    const state = deriveWorkspaceRoots({ bridge: true, list, environments, sessionId: 's1', cwd: '/a' })
    expect(state).toMatchObject({ ready: true, title: '项目', workspaceId: 'w1', environmentId: 'e1' })
    expect(state.roots).toEqual([
      { path: '/a', name: 'a', main: true },
      { path: '/b', name: 'b', main: false },
    ])
  })

  it('工作区/环境未就绪或无桥时回退会话 cwd 单根', () => {
    const list = { items: [{ workspaceId: 'w1', defaultEnvironmentId: 'e1', title: '项目', sessionIds: ['s1'] }] }
    expect(deriveWorkspaceRoots({ bridge: false, cwd: '/c' }).roots)
      .toEqual([{ path: '/c', name: 'c', main: true }])
    expect(deriveWorkspaceRoots({ bridge: true, list, environments: [], sessionId: 's1', cwd: '/c' }).roots)
      .toEqual([{ path: '/c', name: 'c', main: true }])
    expect(deriveWorkspaceRoots({ bridge: true, list: { items: [] }, environments: [], sessionId: 's1', cwd: '/c' }).roots)
      .toEqual([{ path: '/c', name: 'c', main: true }])
    expect(deriveWorkspaceRoots({ bridge: true, cwd: null }).ready).toBe(false)
  })
})

describe('flattenWorkspaceTree', () => {
  it('单根直接展示子项，展开目录并按错误/加载显示内联占位', () => {
    const entries: Record<string, any> = {
      '/work': [
        { name: 'src', path: '/work/src', type: 'directory' },
        { name: 'a.ts', path: '/work/a.ts', type: 'file' },
      ],
      '/work/src': [{ name: 'b.ts', path: '/work/src/b.ts', type: 'file' }],
    }
    const rows = flattenWorkspaceTree(
      [root('/work', 'work')],
      (dir) => entries[dir] ?? null,
      { '/work/src': true },
      {},
    )
    expect(rows.map((row) => [row.e?.path, row.depth, row.root === true])).toEqual([
      ['/work/src', 0, false],
      ['/work/src/b.ts', 1, false],
      ['/work/a.ts', 0, false],
    ])
    const failed = flattenWorkspaceTree(
      [root('/work', 'work')],
      (dir) => dir === '/work' ? [{ name: 'locked', path: '/work/locked', type: 'directory' }] : null,
      { '/work/locked': true },
      {},
      { '/work/locked': '权限不足' },
    )
    expect(failed.find((row) => row.text === '权限不足')?.depth).toBe(1)
    const loading = flattenWorkspaceTree(
      [root('/work', 'work')],
      (dir) => dir === '/work' ? [{ name: 'slow', path: '/work/slow', type: 'directory' }] : null,
      { '/work/slow': true },
      { '/work/slow': true },
    )
    expect(loading.find((row) => row.text === '加载中…')?.depth).toBe(1)
  })

  it('多根显示根行（默认展开，可折叠）与按根嵌套的条目', () => {
    const roots = [root('/a', 'a'), root('/b', 'b')]
    const entries: Record<string, any> = {
      '/a': [
        { name: 'x', path: '/a/x', type: 'directory' },
        { name: 'a.ts', path: '/a/a.ts', type: 'file' },
      ],
      '/a/x': [{ name: 'in.ts', path: '/a/x/in.ts', type: 'file' }],
      '/b': [{ name: 'b.ts', path: '/b/b.ts', type: 'file' }],
    }
    const rows = flattenWorkspaceTree(roots, (dir) => entries[dir] ?? null, {}, {})
    expect(rows.map((row) => [row.e?.path, row.depth, row.root === true])).toEqual([
      ['/a', 0, true],
      ['/a/x', 1, false],
      ['/a/a.ts', 1, false],
      ['/b', 0, true],
      ['/b/b.ts', 1, false],
    ])
    const collapsed = flattenWorkspaceTree(roots, (dir) => entries[dir] ?? null, { '/b': false }, {})
    expect(collapsed.some((row) => row.e?.path === '/b')).toBe(true)
    expect(collapsed.some((row) => row.e?.path === '/b/b.ts')).toBe(false)
    expect(rows.find((row) => row.e?.path === '/a')?.isOpen).toBe(true)
  })

  it('嵌套的第二个根只在自己的根行出现，不在外层根里重复', () => {
    const roots = [root('/a', 'a', true), root('/a/nested', 'nested')]
    const entries: Record<string, any> = {
      '/a': [
        { name: 'nested', path: '/a/nested', type: 'directory' },
        { name: 'top.ts', path: '/a/top.ts', type: 'file' },
      ],
      '/a/nested': [{ name: 'n.ts', path: '/a/nested/n.ts', type: 'file' }],
    }
    const rows = flattenWorkspaceTree(roots, (dir) => entries[dir] ?? null, {}, {})
    expect(rows.map((row) => [row.e?.path, row.depth, row.root === true])).toEqual([
      ['/a', 0, true],
      ['/a/top.ts', 1, false],
      ['/a/nested', 0, true],
      ['/a/nested/n.ts', 1, false],
    ])
  })
})
