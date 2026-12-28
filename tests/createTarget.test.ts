/**
 * 资源管理器工具栏新建落点：选中目录 → 该目录；选中文件 → 父目录；无选择 → 根目录。
 */
import { describe, expect, it } from 'vitest'
import { createTargetDir } from '../src/client/sidebar/createTarget.js'

describe('createTargetDir', () => {
  it('未选择时落到工作区根目录', () => {
    expect(createTargetDir(null)).toBe('')
    expect(createTargetDir(undefined)).toBe('')
    expect(createTargetDir({ path: '', type: 'directory' })).toBe('')
  })

  it('选中目录时落在该目录', () => {
    expect(createTargetDir({ path: 'src', type: 'directory' })).toBe('src')
    expect(createTargetDir({ path: 'src/client', type: 'directory' })).toBe('src/client')
  })

  it('选中文件时落在其父目录', () => {
    expect(createTargetDir({ path: 'main.c', type: 'file' })).toBe('')
    expect(createTargetDir({ path: 'src/main.c', type: 'file' })).toBe('src')
    expect(createTargetDir({ path: 'a/b/c.py', type: 'other' })).toBe('a/b')
  })
})
