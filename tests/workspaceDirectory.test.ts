import { describe, expect, it } from 'vitest'
import { workspaceList } from '../src/workspaceDirectory.js'

describe('workspaceList', () => {
  it('keeps the legacy workspace.path shape used by DSH 0.2 and earlier', () => {
    const ctx = { get: () => ({ list: () => [{ path: 'D:/a', title: 'A' }, { path: '', title: 'Empty' }] }) }
    expect(workspaceList(ctx)).toEqual([{ path: 'D:/a', title: 'A' }])
  })

  it('resolves the default environment main directory on DSH 0.4', () => {
    const registry = {
      list: () => [
        { title: 'Project', defaultEnvironmentId: 'env-1' },
        { title: 'Broken', defaultEnvironmentId: 'env-missing' },
        { title: 'Blank', defaultEnvironmentId: 'env-empty' },
      ],
      environments: {
        mainDirectory: (id: string) => {
          if (id === 'env-1') return 'D:/project'
          if (id === 'env-missing') throw new Error('gone')
          return ''
        },
      },
    }
    const ctx = { get: (name: string) => name === 'workspaceRegistry' ? registry : undefined }
    expect(workspaceList(ctx)).toEqual([{ path: 'D:/project', title: 'Project' }])
  })

  it('returns an empty list when the registry or its list is unavailable', () => {
    expect(workspaceList({ get: () => undefined })).toEqual([])
    expect(workspaceList({ get: () => ({}) })).toEqual([])
    expect(workspaceList({ get: () => ({ list: () => null }) })).toEqual([])
  })
})
