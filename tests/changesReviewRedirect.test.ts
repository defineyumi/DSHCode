import { describe, expect, it } from 'vitest'
import { changesReviewIndex, parseChangesReviewAddress, resolveFileEntryPath, resolveWorkspaceFile } from '../src/client/changesReviewRedirect.js'

describe('official changes-review redirect helpers', () => {
  it('parses the changes-review resource address', () => {
    expect(parseChangesReviewAddress('dsh-resource://changes-review/session/session-abc/42/7')).toEqual({
      sessionId: 'session-abc', seq: 42, turn: 7,
    })
    expect(parseChangesReviewAddress('dsh-resource://changes-review/session/session%2Fabc/42/7')).toEqual({
      sessionId: 'session/abc', seq: 42, turn: 7,
    })
    expect(parseChangesReviewAddress('dsh-resource://file/session/session-abc/README.md')).toBeUndefined()
    expect(parseChangesReviewAddress('dsh-resource://changes-review/session/session-abc/not-a-seq/7')).toBeUndefined()
    expect(parseChangesReviewAddress(undefined)).toBeUndefined()
  })

  it('resolves a summary path against the turn cwd', () => {
    expect(resolveWorkspaceFile('/home/dev', 'dsh-cursorlike/README.md')).toBe('/home/dev/dsh-cursorlike/README.md')
    expect(resolveWorkspaceFile('/home/dev', 'C:/tmp/a.txt')).toBe('C:/tmp/a.txt')
    expect(resolveWorkspaceFile('C:\\work', 'src\\a.ts')).toBe('C:/work/src/a.ts')
    expect(resolveWorkspaceFile('', 'relative.txt')).toBeUndefined()
    expect(resolveWorkspaceFile('/home/dev', '')).toBeUndefined()
  })

  it('resolves the single-file entry buttons used in chat', () => {
    const button = (attrs: Record<string, string>, text = '') => ({
      getAttribute: (name: string) => attrs[name] ?? null,
      textContent: text,
    })
    expect(resolveFileEntryPath(button({ title: '/home/dev/a.ts' }))).toBe('/home/dev/a.ts')
    expect(resolveFileEntryPath(button({ 'aria-label': '打开 `docs/progress.md`' }))).toBe('docs/progress.md')
    expect(resolveFileEntryPath(button({ 'aria-label': 'queued a.ts, b.ts' }))).toBeUndefined()
    expect(resolveFileEntryPath(button({ title: '/a/b.ts', 'aria-haspopup': 'menu' }))).toBeUndefined()
    expect(resolveFileEntryPath(button({}, 'docs/a.md'))).toBe('docs/a.md')
    expect(resolveFileEntryPath(null)).toBeUndefined()
  })

  it('reads a safe file index from openResource options', () => {
    expect(changesReviewIndex({ params: { index: 2 } })).toBe(2)
    expect(changesReviewIndex({ params: { index: -1 } })).toBe(0)
    expect(changesReviewIndex({ params: { index: '1' } })).toBe(0)
    expect(changesReviewIndex(undefined)).toBe(0)
  })
})
