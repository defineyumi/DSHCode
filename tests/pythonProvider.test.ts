/**
 * Python provider（Pyright/basedpyright）解析回归：手动配置时按服务器名决定是否追加
 * `--stdio`（Pyright 必须显式传，pylsp 等不需要），以及 .py/.pyi 的文件类型归属。
 * @author ddj 2026年12月28号
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { langOfPath } from '../src/lsp/config.js'
import { resolvePythonProvider } from '../src/lsp/providers.js'

const dirs: string[] = []

function fakeBin(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-python-provider-'))
  dirs.push(dir)
  const file = join(dir, name)
  writeFileSync(file, '#!/bin/sh\n', { mode: 0o755 })
  return file
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('resolvePythonProvider 手动配置', () => {
  it('pyright-langserver 追加 --stdio', () => {
    const bin = fakeBin('pyright-langserver')
    const spec = resolvePythonProvider({ path: bin })
    expect(spec.languageId).toBe('python')
    expect(spec.ready).toBe(true)
    expect(spec.kind).toBe('manual')
    expect(spec.argv).toEqual([bin, '--stdio'])
    expect(spec.providerName).toBe('Pyright')
  })

  it('basedpyright-langserver 追加 --stdio 并识别名称', () => {
    const bin = fakeBin('basedpyright-langserver')
    const spec = resolvePythonProvider({ path: bin })
    expect(spec.argv).toEqual([bin, '--stdio'])
    expect(spec.providerName).toBe('basedpyright')
  })

  it('其它 Python LSP（pylsp）不追加 --stdio', () => {
    const bin = fakeBin('pylsp')
    const spec = resolvePythonProvider({ path: bin })
    expect(spec.argv).toEqual([bin])
    expect(spec.providerName).toBe('pylsp')
  })
})

describe('Python 文件类型归属', () => {
  it('.py/.pyi/.pyw 都归入 python', () => {
    expect(langOfPath('src/app.py')).toBe('python')
    expect(langOfPath('types/mod.pyi')).toBe('python')
    expect(langOfPath('gui/py.pyw')).toBe('python')
  })
})
