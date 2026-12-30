// @ts-nocheck
import { describe, expect, it, vi } from 'vitest'

const { fetchDiagnostics } = vi.hoisted(() => ({ fetchDiagnostics: vi.fn() }))
vi.mock('../src/client/monaco/lsp/lspClient.js', () => ({ fetchDiagnostics }))

import { clearDiagnostics, refreshDiagnostics } from '../src/client/monaco/lsp/diagnostics.js'

function fakeMonaco() {
  const calls = []
  return {
    calls,
    monaco: {
      MarkerSeverity: { Error: 8, Warning: 4, Info: 2, Hint: 1 },
      MarkerTag: { Unnecessary: 1, Deprecated: 2 },
      editor: { setModelMarkers: (...args) => calls.push(args) },
    },
  }
}

function diagnostic(message) {
  return [{ message, severity: 1, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } } }]
}

describe('LSP diagnostics marker dedupe', () => {
  it('does not repaint markers when the diagnostic snapshot is unchanged', async () => {
    const { monaco, calls } = fakeMonaco()
    const model = { isDisposed: () => false }
    fetchDiagnostics.mockResolvedValue(diagnostic('bad'))

    await refreshDiagnostics(monaco, model, 'a.cpp')
    await refreshDiagnostics(monaco, model, 'a.cpp')
    expect(calls).toHaveLength(1)

    fetchDiagnostics.mockResolvedValue(diagnostic('worse'))
    await refreshDiagnostics(monaco, model, 'a.cpp')
    expect(calls).toHaveLength(2)
  })

  it('clearDiagnostics resets the remembered snapshot', async () => {
    const { monaco, calls } = fakeMonaco()
    const model = { isDisposed: () => false }
    fetchDiagnostics.mockResolvedValue(diagnostic('bad'))

    await refreshDiagnostics(monaco, model, 'a.cpp')
    clearDiagnostics(monaco, model)
    await refreshDiagnostics(monaco, model, 'a.cpp')
    expect(calls).toHaveLength(3)
    expect(calls[1][2]).toEqual([])
  })
})
