// @ts-nocheck
/**
 * dsh-cursorlike client — 额外语言注册（CMake / Makefile）。
 *
 * Monaco 随包分发的 basic-languages 不含 CMake 与 Makefile，二者在 C/C++ 工程里
 * 却很常见；未识别时只能以 plaintext 阅读。本模块在 Monaco 加载完成后注册：
 * - CMake：CMakeLists.txt / *.cmake / *.cmake.in 的语法分色、括号/注释/折叠配置，
 *   以及常用命令补全；
 * - Makefile：Makefile / *.mk / *.make 的注释、变量赋值、目标与 recipe 分色。
 *
 * 幂等：window.monaco 及语言注册表在插件热重载后仍然存活，因此只在语言 id
 * 尚未注册时写入，避免重复注册抛错或重复补全。
 * @author ddj 2026年12月30号
 */

export const CMAKE_LANGUAGE_ID = 'cmake'
export const MAKEFILE_LANGUAGE_ID = 'makefile'

/** CMake 常用命令（补全条目）：[命令, 说明]。 */
const CMAKE_COMMANDS = [
  ['add_compile_definitions', '添加编译宏'],
  ['add_compile_options', '添加编译选项'],
  ['add_custom_command', '添加自定义构建命令'],
  ['add_custom_target', '添加自定义目标'],
  ['add_definitions', '添加定义'],
  ['add_executable', '添加可执行目标'],
  ['add_library', '添加库目标'],
  ['add_link_options', '添加链接选项'],
  ['add_subdirectory', '添加子目录'],
  ['add_test', '添加测试'],
  ['aux_source_directory', '收集目录源文件'],
  ['break', '跳出循环'],
  ['cmake_minimum_required', '指定最低 CMake 版本'],
  ['cmake_parse_arguments', '解析函数参数'],
  ['cmake_policy', '设置 CMake 策略'],
  ['configure_file', '复制并替换配置文件中的变量'],
  ['continue', '继续循环'],
  ['define_property', '定义属性'],
  ['else', '条件分支（否则）'],
  ['elseif', '条件分支（否则如果）'],
  ['enable_language', '启用语言'],
  ['enable_testing', '启用测试'],
  ['endforeach', '结束循环'],
  ['endfunction', '结束函数'],
  ['endif', '结束条件'],
  ['endmacro', '结束宏'],
  ['endwhile', '结束 while'],
  ['file', '文件系统操作'],
  ['find_library', '查找库'],
  ['find_package', '查找并加载外部包'],
  ['find_path', '查找头文件路径'],
  ['find_program', '查找可执行程序'],
  ['foreach', '遍历列表'],
  ['function', '定义函数'],
  ['get_cmake_property', '读取 CMake 属性'],
  ['get_filename_component', '解析路径/文件名'],
  ['get_property', '读取属性'],
  ['get_target_property', '读取目标属性'],
  ['if', '条件判断'],
  ['include', '包含 CMake 脚本/模块'],
  ['include_directories', '添加全局头文件目录'],
  ['install', '定义安装规则'],
  ['link_directories', '添加全局库目录'],
  ['link_libraries', '添加全局链接库'],
  ['list', '列表操作'],
  ['macro', '定义宏'],
  ['math', '数学运算'],
  ['message', '输出消息'],
  ['option', '声明开关选项'],
  ['project', '声明工程'],
  ['return', '从函数/文件返回'],
  ['set', '设置变量'],
  ['set_property', '设置属性'],
  ['set_target_properties', '设置目标属性'],
  ['string', '字符串操作'],
  ['target_compile_definitions', '目标编译宏'],
  ['target_compile_features', '目标语言特性'],
  ['target_compile_options', '目标编译选项'],
  ['target_include_directories', '目标头文件目录'],
  ['target_link_directories', '目标库目录'],
  ['target_link_libraries', '目标链接库'],
  ['target_link_options', '目标链接选项'],
  ['target_sources', '目标源文件'],
  ['unset', '取消变量'],
  ['while', 'while 循环'],
]

/** CMake Monarch 语法（命令名、变量、生成表达式、常量与注释）。 */
const CMAKE_TOKENIZER = {
  defaultToken: '',
  ignoreCase: true,
  tokenPostfix: '.cmake',
  brackets: [
    { open: '[', close: ']', token: 'delimiter.square' },
    { open: '(', close: ')', token: 'delimiter.parenthesis' },
    { open: '{', close: '}', token: 'delimiter.curly' },
  ],
  keywords: [
    'if', 'elseif', 'else', 'endif', 'foreach', 'endforeach', 'while', 'endwhile',
    'function', 'endfunction', 'macro', 'endmacro', 'block', 'endblock',
    'break', 'continue', 'return',
  ],
  constants: [
    'on', 'off', 'true', 'false', 'yes', 'no', 'y', 'n', 'ignore', 'required',
    'quiet', 'exact', 'optional', 'all', 'default',
  ],
  operators: [
    'and', 'or', 'not', 'strequal', 'strless', 'strgreater', 'equal', 'less',
    'greater', 'matches', 'version_less', 'version_greater', 'version_equal',
    'version_less_equal', 'version_greater_equal',
  ],
  tokenizer: {
    root: [
      [/#\[\[/, { token: 'comment', next: '@bracketComment' }],
      [/#.*$/, 'comment'],
      [/\[\[/, { token: 'string', next: '@bracketString' }],
      [/"(?:[^"\\]|\\.)*"/, 'string'],
      [/\$\{[^}]*\}/, 'variable'],
      [/\$(?:ENV|CACHE)\{[^}]*\}/, 'variable'],
      [/\$<[^>]*>/, 'variable'],
      [/[0-9]+(?:\.[0-9]+)?/, 'number'],
      [/[a-zA-Z_][\w]*(?=\s*\()/, 'keyword'],
      [/[a-zA-Z_][\w]*/, {
        cases: {
          '@keywords': 'keyword',
          '@constants': 'constant',
          '@operators': 'keyword.operator',
          '@default': 'identifier',
        },
      }],
      [/[=><!~?:&|+\-*\/^%]+/, 'operator'],
      [/[()\[\]{}]/, '@brackets'],
      [/[ \t\r\n]+/, 'white'],
    ],
    bracketComment: [
      [/\]\]/, { token: 'comment', next: '@pop' }],
      [/./, 'comment'],
    ],
    bracketString: [
      [/\]\]/, { token: 'string', next: '@pop' }],
      [/./, 'string'],
    ],
  },
}

/** Makefile Monarch 语法（注释、变量赋值、目标、recipe 与指令）。 */
const MAKEFILE_TOKENIZER = {
  defaultToken: '',
  tokenPostfix: '.makefile',
  brackets: [
    { open: '(', close: ')', token: 'delimiter.parenthesis' },
    { open: '{', close: '}', token: 'delimiter.curly' },
  ],
  directives: [
    'ifeq', 'ifneq', 'ifdef', 'ifndef', 'else', 'endif', 'include', '-include',
    'sinclude', 'export', 'unexport', 'override', 'define', 'endef', 'vpath', 'undefine',
  ],
  tokenizer: {
    root: [
      [/^\s*#.*$/, 'comment'],
      [/^\t.*$/, 'string'],
      [/^(\s*)([A-Za-z_][A-Za-z0-9_.-]*)(\s*)([:+?]?=)/, ['white', 'variable', 'white', 'operator']],
      [/^[^\s#=][^:=]*?:(?!=)/, 'type.identifier'],
      [/^([A-Za-z_-][A-Za-z0-9_-]*)\b/, {
        cases: {
          '@directives': 'keyword',
          '@default': 'identifier',
        },
      }],
      [/\$\([^)]*\)|\$\{[^}]*\}|\$[@<^?*+]/, 'variable'],
      [/"([^"\\]|\\.)*"|'[^']*'/, 'string'],
      [/#.*$/, 'comment'],
      [/[A-Za-z_][A-Za-z0-9_.-]*/, 'identifier'],
      [/[0-9]+/, 'number'],
      [/[:=!<>+\-*\/%]+/, 'operator'],
      [/[()\[\]{}]/, '@brackets'],
      [/[ \t\r\n]+/, 'white'],
    ],
  },
}

/** 当前光标是否位于 CMake 行注释或双引号字符串内（补全避让用）。 */
function inCmakeCommentOrString(line, column) {
  const end = Math.min(line.length, Math.max(0, column - 1))
  let quoted = false
  let escaped = false
  for (let i = 0; i < end; i++) {
    const ch = line[i]
    if (escaped) { escaped = false; continue }
    if (ch === '\\') { escaped = true; continue }
    if (ch === '"') { quoted = !quoted; continue }
    if (ch === '#' && !quoted) return true
  }
  return quoted
}

/** 注册 CMake（语法 + 配置 + 常用命令补全）；语言已存在时跳过。 */
function registerCmake(monaco) {
  if (monaco.languages.getLanguages().some((language) => language.id === CMAKE_LANGUAGE_ID)) return
  monaco.languages.register({
    id: CMAKE_LANGUAGE_ID,
    aliases: ['CMake', 'cmake'],
    extensions: ['.cmake'],
    filenames: ['CMakeLists.txt'],
  })
  monaco.languages.setLanguageConfiguration(CMAKE_LANGUAGE_ID, {
    comments: { lineComment: '#', blockComment: ['#[[', ']]'] },
    brackets: [['(', ')'], ['[', ']'], ['{', '}']],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: "'", close: "'", notIn: ['string'] },
    ],
    surroundingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
    folding: {
      markers: {
        start: /^\s*#\s*region\b/i,
        end: /^\s*#\s*endregion\b/i,
      },
    },
  })
  monaco.languages.setMonarchTokensProvider(CMAKE_LANGUAGE_ID, CMAKE_TOKENIZER)
  const kind = monaco.languages.CompletionItemKind?.Function ?? 3
  monaco.languages.registerCompletionItemProvider(CMAKE_LANGUAGE_ID, {
    provideCompletionItems(model, position) {
      const line = model.getLineContent(position.lineNumber)
      if (inCmakeCommentOrString(line, position.column)) return { suggestions: [] }
      const word = model.getWordUntilPosition(position)
      const prefix = String(word.word || '').toLowerCase()
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
      return {
        suggestions: CMAKE_COMMANDS
          .filter(([label]) => !prefix || label.startsWith(prefix))
          .map(([label, detail]) => ({
            label,
            kind,
            detail,
            documentation: detail,
            insertText: label,
            range,
            sortText: label,
          })),
      }
    },
  })
}

/** 注册 Makefile；语言已存在时跳过。 */
function registerMakefile(monaco) {
  if (monaco.languages.getLanguages().some((language) => language.id === MAKEFILE_LANGUAGE_ID)) return
  monaco.languages.register({
    id: MAKEFILE_LANGUAGE_ID,
    aliases: ['Makefile', 'makefile', 'make'],
    extensions: ['.mk', '.make'],
    filenames: ['Makefile', 'makefile', 'GNUmakefile', 'BSDmakefile', 'Makefile.am', 'Makefile.in'],
  })
  monaco.languages.setLanguageConfiguration(MAKEFILE_LANGUAGE_ID, {
    comments: { lineComment: '#' },
    brackets: [['(', ')'], ['[', ']'], ['{', '}']],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: "'", close: "'", notIn: ['string'] },
    ],
    surroundingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  })
  monaco.languages.setMonarchTokensProvider(MAKEFILE_LANGUAGE_ID, MAKEFILE_TOKENIZER)
}

/**
 * 在 Monaco 加载完成后注册本插件的额外语言。
 * @author ddj 2026年12月30号
 * @param monaco Monaco API（window.monaco）。
 */
export function registerExtraLanguages(monaco) {
  if (!monaco?.languages || typeof monaco.languages.register !== 'function') return
  try {
    registerCmake(monaco)
  } catch (error) {
    console.warn('[dsh-cursorlike] 注册 CMake 语言失败：' + String(error))
  }
  try {
    registerMakefile(monaco)
  } catch (error) {
    console.warn('[dsh-cursorlike] 注册 Makefile 语言失败：' + String(error))
  }
}
