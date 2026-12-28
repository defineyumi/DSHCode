/**
 * LSP 跳转路径转换回归：file:///home/... 丢失前导斜杠会导致工作区 root 匹配失败，
 * 跳转被当成工作区外文件打开（edrv:///home/dev/... → 文件不存在）。
 * @author ddj 2026年12月28号
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lspUriToAbs, targetOpenPath, toEdrvUri } from '../src/client/monaco/lsp/lspClient.js'

const scope = globalThis as Record<string, unknown>
const originalWindow = scope.window

beforeEach(() => {
  scope.window = {
    monaco: {
      Uri: {
        // 只需模拟 toEdrvUri 用到的 Uri.parse 返回值（字符串形态）
        parse: (value: string) => value,
      },
    },
  }
})

afterEach(() => {
  if (originalWindow === undefined) delete scope.window
  else scope.window = originalWindow
})

describe('lspUriToAbs file URI 归一', () => {
  it('Unix file URI 保留前导斜杠', () => {
    expect(lspUriToAbs('file:///home/dev/project/deploy/main.c')).toBe('/home/dev/project/deploy/main.c')
  })

  it('Windows 盘符 URI 去掉盘符前导斜杠', () => {
    expect(lspUriToAbs('file:///D:/w/EventId.lua')).toBe('D:/w/EventId.lua')
  })

  it('edrv Uri 对象转工作区相对路径', () => {
    expect(lspUriToAbs({ scheme: 'edrv', path: '/project/deploy/main.c' })).toBe('project/deploy/main.c')
  })
})

describe('toEdrvUri 按工作区 root 归一', () => {
  it('Unix 绝对路径转工作区相对 edrv URI', () => {
    expect(toEdrvUri('file:///home/dev/project/deploy/main.c', '/home/dev')).toBe('edrv:///project/deploy/main.c')
  })

  it('Windows 盘符 root 匹配', () => {
    expect(toEdrvUri('file:///D:/w/controller.h', 'D:/w')).toBe('edrv:///controller.h')
  })

  it('root 不匹配时保留绝对路径（工作区外文件）', () => {
    expect(toEdrvUri('file:///opt/x.c', '/home/dev')).toBe('edrv:///opt/x.c')
  })
})

describe('targetOpenPath 目标路径', () => {
  it('使用 location 上保留的原始 LSP uri 与 root', () => {
    expect(targetOpenPath({
      uri: 'edrv:///project/deploy/main.c',
      lspUri: 'file:///home/dev/project/deploy/main.c',
      lspRoot: '/home/dev',
    })).toBe('project/deploy/main.c')
  })
})
