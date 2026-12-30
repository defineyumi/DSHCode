// @ts-nocheck
import { describe, expect, it } from 'vitest'
import { langOf } from '../src/client/monaco/loader.js'
import { registerExtraLanguages } from '../src/client/monaco/languages.js'

describe('Monaco extra language mapping', () => {
  it('recognizes CMakeLists files and CMake modules', () => {
    expect(langOf('CMakeLists.txt')).toBe('cmake')
    expect(langOf('/tmp/proj/CMakeLists.txt')).toBe('cmake')
    expect(langOf('cmakelists.txt')).toBe('cmake')
    expect(langOf('cmake/helpers.cmake')).toBe('cmake')
    expect(langOf('cmake/config.cmake.in')).toBe('cmake')
  })

  it('recognizes Makefiles', () => {
    expect(langOf('Makefile')).toBe('makefile')
    expect(langOf('makefile')).toBe('makefile')
    expect(langOf('GNUmakefile')).toBe('makefile')
    expect(langOf('Makefile.am')).toBe('makefile')
    expect(langOf('rules.mk')).toBe('makefile')
    expect(langOf('app.make')).toBe('makefile')
  })

  it('maps additional common engineering suffixes', () => {
    expect(langOf('api/service.proto')).toBe('proto')
    expect(langOf('schema.graphql')).toBe('graphql')
    expect(langOf('deploy/main.tf')).toBe('hcl')
    expect(langOf('shader.wgsl')).toBe('wgsl')
    expect(langOf('contract.sol')).toBe('sol')
    expect(langOf('README.rst')).toBe('restructuredtext')
  })

  it('keeps plaintext for unrecognized text files', () => {
    expect(langOf('notes.txt')).toBe('plaintext')
    expect(langOf('README.md')).toBe('markdown')
    expect(langOf('Dockerfile')).toBe('dockerfile')
  })
})

describe('extra language registration', () => {
  function fakeMonaco() {
    const languages = []
    const tokenizers = new Map()
    const completion = new Map()
    const configs = new Map()
    const monaco = {
      Range: class {
        constructor(line, column, endLine, endColumn) {
          Object.assign(this, { line, column, endLine, endColumn })
        }
      },
      languages: {
        getLanguages: () => languages,
        register: (definition) => { languages.push(definition) },
        setLanguageConfiguration: (id, config) => { configs.set(id, config) },
        setMonarchTokensProvider: (id, provider) => { tokenizers.set(id, provider) },
        registerCompletionItemProvider: (id, provider) => {
          completion.set(id, provider)
          return { dispose() {} }
        },
        CompletionItemKind: { Function: 3 },
      },
    }
    return { monaco, languages, tokenizers, completion, configs }
  }

  it('registers CMake and Makefile once (idempotent on HMR)', () => {
    const { monaco, languages, tokenizers, completion, configs } = fakeMonaco()
    registerExtraLanguages(monaco)
    expect(languages.map((language) => language.id)).toEqual(['cmake', 'makefile'])
    expect(tokenizers.has('cmake')).toBe(true)
    expect(tokenizers.has('makefile')).toBe(true)
    expect(configs.get('cmake').comments.lineComment).toBe('#')
    expect(completion.has('cmake')).toBe(true)
    registerExtraLanguages(monaco)
    expect(languages.map((language) => language.id)).toEqual(['cmake', 'makefile'])
  })

  it('offers CMake command completions and skips comments/strings', () => {
    const { monaco, completion } = fakeMonaco()
    registerExtraLanguages(monaco)
    const provider = completion.get('cmake')
    const model = {
      getLineContent: () => 'cmake_minimum_required(VERSION 3.16)',
      getWordUntilPosition: () => ({ word: 'cmake_', startColumn: 1, endColumn: 7 }),
    }
    const result = provider.provideCompletionItems(model, { lineNumber: 1, column: 7 })
    expect(result.suggestions.some((item) => item.label === 'cmake_minimum_required')).toBe(true)
    const comments = {
      getLineContent: () => '# cmake_',
      getWordUntilPosition: () => ({ word: 'cmake_', startColumn: 3, endColumn: 9 }),
    }
    expect(provider.provideCompletionItems(comments, { lineNumber: 1, column: 9 }).suggestions).toEqual([])
  })
})
