/**
 * 同名页签路径消歧（最短唯一目录后缀）测试。
 */
import { describe, expect, it } from 'vitest'
import { tabPathHints } from '../src/client/tabLabels.js'

describe('tabPathHints', () => {
  it('没有同名页签时不附加任何标签', () => {
    expect(tabPathHints(['main.c', 'README.md', 'src/index.ts'], '/work')).toEqual({})
  })

  it('同名页签取最短可区分的父目录', () => {
    expect(tabPathHints(['src/client/index.ts', 'src/server/index.ts'], '/work')).toEqual({
      'src/client/index.ts': 'client',
      'src/server/index.ts': 'server',
    })
  })

  it('直接父目录同名时继续向前扩展', () => {
    expect(tabPathHints(['a/foo/x.ts', 'b/foo/x.ts'], '/work')).toEqual({
      'a/foo/x.ts': 'a/foo',
      'b/foo/x.ts': 'b/foo',
    })
  })

  it('工作区根下的同名文件没有目录标签，另一侧带目录', () => {
    expect(tabPathHints(['README.md', 'docs/README.md'], '/work')).toEqual({
      'README.md': '',
      'docs/README.md': 'docs',
    })
  })

  it('绝对路径按工作区相对目录取标签，工作区外按自身目录', () => {
    expect(tabPathHints(['/work/src/a/index.ts', '/work/src/b/index.ts'], '/work')).toEqual({
      '/work/src/a/index.ts': 'a',
      '/work/src/b/index.ts': 'b',
    })
    expect(tabPathHints(['/elsewhere/foo/x.ts', '/work/bar/x.ts'], '/work')).toEqual({
      '/elsewhere/foo/x.ts': 'foo',
      '/work/bar/x.ts': 'bar',
    })
  })

  it('兼容 Windows 分隔符与盘符', () => {
    expect(tabPathHints(['C:\\work\\src\\a\\index.ts', 'C:\\work\\src\\b\\index.ts'], 'C:\\work')).toEqual({
      'C:\\work\\src\\a\\index.ts': 'a',
      'C:\\work\\src\\b\\index.ts': 'b',
    })
  })
})
