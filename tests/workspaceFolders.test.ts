/**
 * DSH 工作区文件夹辅助（纯函数 + 服务桥）测试。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  appendWorkspaceFolder, createWorkspaceFoldersBridge, environmentOf, findSessionWorkspace,
  isAbsoluteWorkspaceFolder, makeMainWorkspaceFolder, normalizeWorkspaceFolder, pickerBackendKindOf,
  removeWorkspaceFolder, workspaceFolderAddErrorText, workspaceFolderErrorText, workspaceFolderName,
  workspaceFolderRows, type WorkspaceDirectoryResource,
} from '../src/client/workspaceFolders.js'

const dir = (path: string): WorkspaceDirectoryResource => ({ kind: 'dir', path })
const workspace = (id: string, envId: string, path: string, sessionIds: string[] = []) => ({
  workspaceId: id, defaultEnvironmentId: envId, path, sessionIds,
})

describe('workspaceFolders helpers', () => {
  it('归一化比较用路径并判断绝对路径', () => {
    expect(normalizeWorkspaceFolder('/home/you/project/')).toBe('/home/you/project')
    expect(normalizeWorkspaceFolder('C:\\work\\app\\')).toBe('C:/work/app')
    expect(normalizeWorkspaceFolder('/')).toBe('/')
    expect(isAbsoluteWorkspaceFolder('/home/you')).toBe(true)
    expect(isAbsoluteWorkspaceFolder('C:\\work')).toBe(true)
    expect(isAbsoluteWorkspaceFolder('relative/dir')).toBe(false)
    expect(workspaceFolderName('/home/you/project')).toBe('project')
  })

  it('按会话归属、cwd 主目录、环境目录依次定位工作区', () => {
    const items = [workspace('w1', 'e1', '/work'), workspace('w2', 'e2', '/other')]
    expect(findSessionWorkspace(items, 's2', '/work')?.workspaceId).toBe('w1')
    expect(findSessionWorkspace([workspace('w1', 'e1', '/work', ['s1'])], 's1', '/other')?.workspaceId).toBe('w1')
    // sessionIds 缺失时，cwd 落在环境目录内也能定位（取最具体的一层）
    const nested = [
      workspace('outer', 'e0', '/work'),
      workspace('inner', 'e1', '/work/app'),
    ]
    const envs = [
      { environmentId: 'e0', resources: [dir('/work')] },
      { environmentId: 'e1', resources: [dir('/work/app')] },
    ]
    expect(findSessionWorkspace(nested, '', '/work/app/packages/a', envs)?.workspaceId).toBe('inner')
  })

  it('追加文件夹校验输入与重复', () => {
    const start = [dir('/work')]
    expect(appendWorkspaceFolder(start, '')).toEqual({ ok: false, reason: 'empty' })
    expect(appendWorkspaceFolder(start, 'relative')).toEqual({ ok: false, reason: 'not-absolute' })
    expect(appendWorkspaceFolder(start, '/work/')).toEqual({ ok: false, reason: 'duplicate' })
    expect(appendWorkspaceFolder(start, '/work/app')).toEqual({ ok: true, resources: [dir('/work'), dir('/work/app')] })
    expect(workspaceFolderAddErrorText('duplicate')).toContain('已经')
  })

  it('移除与设为主目录保持“至少一个”与顺序', () => {
    const start = [dir('/a'), dir('/b'), dir('/c')]
    expect(removeWorkspaceFolder([dir('/a')], '/a')).toBeNull()
    expect(removeWorkspaceFolder(start, '/b')).toEqual([dir('/a'), dir('/c')])
    expect(removeWorkspaceFolder(start, '/missing')).toBeNull()
    expect(makeMainWorkspaceFolder(start, '/c')).toEqual([dir('/c'), dir('/a'), dir('/b')])
    expect(makeMainWorkspaceFolder(start, '/a')).toBeNull()
    expect(makeMainWorkspaceFolder(start, '/missing')).toBeNull()
  })

  it('生成展示行并标记主目录/不可用', () => {
    expect(workspaceFolderRows([dir('/a'), dir('/b')], new Set(['/b']))).toEqual([
      { path: '/a', name: 'a', main: true, unavailable: false },
      { path: '/b', name: 'b', main: false, unavailable: true },
    ])
    expect(environmentOf([{ environmentId: 'e1', resources: [dir('/a')] }], { workspaceId: 'w', defaultEnvironmentId: 'e1' }))
      .toMatchObject({ environmentId: 'e1' })
    expect(environmentOf([], { workspaceId: 'w', defaultEnvironmentId: 'e1' })).toBeUndefined()
  })

  it('翻译 DSH 写失败错误码', () => {
    expect(workspaceFolderErrorText({ rpcError: { code: 'workspace/environment-resources-invalid' } })).toContain('不存在')
    expect(workspaceFolderErrorText(new Error('workspace/environment-not-found'))).toContain('已经不存在')
    expect(workspaceFolderErrorText(new Error('boom'))).toBe('保存失败：boom')
  })

  it('服务桥只在能力齐全时创建，并包装成稳定快照源', async () => {
    expect(createWorkspaceFoldersBridge(undefined)).toBeUndefined()
    expect(createWorkspaceFoldersBridge({})).toBeUndefined()
    const items = [workspace('w1', 'e1', '/work')]
    const envs = [{ environmentId: 'e1', resources: [dir('/work')] }]
    const updateEnvironment = vi.fn().mockResolvedValue({})
    const list = { getSnapshot: () => ({ items }), subscribe: () => () => {} }
    const environments = { getSnapshot: () => envs, subscribe: () => () => {} }
    const realignBlank = vi.fn()
    const bridge = createWorkspaceFoldersBridge({
      list, environments, updateEnvironment,
      checkResources: vi.fn().mockResolvedValue(true),
      unavailableDirectories: { getSnapshot: () => new Set(['/x']), subscribe: () => () => {} },
    }, () => Promise.resolve('/picked'), 'native', realignBlank)
    expect(bridge).toBeDefined()
    expect(bridge?.list.getSnapshot().items?.[0]?.workspaceId).toBe('w1')
    expect(bridge?.pickerKind).toBe('native')
    await bridge?.updateEnvironment('e1', [dir('/work'), dir('/other')])
    expect(updateEnvironment).toHaveBeenCalledWith('e1', [dir('/work'), dir('/other')])
    await expect(bridge?.pickDirectory?.()).resolves.toBe('/picked')
    bridge?.realignBlank?.('w1')
    expect(realignBlank).toHaveBeenCalledWith('w1')
  })

  it('解析目录选择器后端标记', () => {
    expect(pickerBackendKindOf({ kind: 'native' })).toBe('native')
    expect(pickerBackendKindOf({ kind: 'browse' })).toBe('browse')
    expect(pickerBackendKindOf(null)).toBeUndefined()
    expect(pickerBackendKindOf({})).toBeUndefined()
  })
})
