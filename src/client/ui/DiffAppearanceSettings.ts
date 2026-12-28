// @ts-nocheck
/**
 * dsh-cursorlike client — 设置页「差异外观」：新增/删除行的颜色、对比度、透明度。
 *
 * 每个明暗主题各有一组控件；改动即时刷新页内预览，并在停止操作后防抖写入
 * Host Config（全部字段 volatile，不重载插件）。写入后的正式生效由
 * client/index.ts 的设置监听调用 setActiveDiffAppearance + syncDiffCssVariables，
 * 这里额外在本地先应用一次，保证当前编辑器/预览不等待往返。
 */
import React from 'react'
import '../styles/mcp.css'
import { SettingsContext } from '../settingsContext.js'
import {
  DIFF_APPEARANCE_DEFAULTS,
  DIFF_CONTRAST_MAX,
  DIFF_CONTRAST_MIN,
  DIFF_OPACITY_MAX,
  DIFF_OPACITY_MIN,
  diffPaletteOf,
  normalizeDiffAppearance,
} from '../../shared/diffAppearance.js'
import { setActiveDiffAppearance } from '../diffAppearance.js'
import { syncDiffCssVariables } from '../monaco/theme.js'

/** 两套明暗主题的控件字段映射与预览用编辑器底色。 */
const SCHEMES = [
  {
    id: 'light',
    title: '亮色主题',
    editorBg: '#ffffff',
    editorFg: '#1e1e1e',
    added: 'diffAddedLight',
    removed: 'diffRemovedLight',
    opacity: 'diffOpacityLight',
    contrast: 'diffContrastLight',
  },
  {
    id: 'dark',
    title: '暗色主题',
    editorBg: '#1e1e1e',
    editorFg: '#d4d4d4',
    added: 'diffAddedDark',
    removed: 'diffRemovedDark',
    opacity: 'diffOpacityDark',
    contrast: 'diffContrastDark',
  },
]

/**
 * 把一组设置立即应用到当前客户端（预览/已挂载编辑器），供本地乐观更新。
 * @param next 完整设置对象
 */
function applyLocally(next) {
  try {
    const changed = setActiveDiffAppearance(next)
    syncDiffCssVariables()
    if (changed) window.dispatchEvent(new CustomEvent('edrv:theme-change', { detail: {} }))
  } catch {
    // 预览失败不影响表单；后续 host 同步仍会重试应用。
  }
}

/** 差异外观设置面板。 */
export function DiffAppearanceSettings() {
  const settings = React.useContext(SettingsContext)
  const [snapshot, setSnapshot] = React.useState(() => settings?.getSnapshot?.())
  const [form, setForm] = React.useState(() => normalizeDiffAppearance(settings?.getSnapshot?.()?.value))
  const formRef = React.useRef(form)
  formRef.current = form
  const dirtyRef = React.useRef({})
  const timerRef = React.useRef(null)
  const writingRef = React.useRef(0)

  // 配置快照：状态/可写性始终跟随；表单只在没有本地待写/在途写入时回填，避免滑块被旧值回跳。
  React.useEffect(() => {
    if (!settings) return undefined
    const sync = () => {
      const next = settings.getSnapshot?.()
      setSnapshot(next)
      if (!next || next.status === 'loading') return
      if (Object.keys(dirtyRef.current).length > 0 || timerRef.current || writingRef.current > 0) return
      const normalized = normalizeDiffAppearance(next.value)
      formRef.current = normalized
      setForm(normalized)
    }
    sync()
    return settings.subscribe?.(sync)
  }, [settings])

  const writable = snapshot?.status === 'ready' && snapshot?.writable !== false && typeof settings?.set === 'function'

  /** 防抖写入 Host Config，并把本地改动应用到当前客户端。 */
  const flush = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const dirty = dirtyRef.current
    dirtyRef.current = {}
    const next = normalizeDiffAppearance(formRef.current)
    applyLocally(next)
    const entries = Object.entries(dirty)
    if (!entries.length || typeof settings?.set !== 'function') return
    const latest = settings.getSnapshot?.()
    if (!latest || latest.status !== 'ready' || latest.writable === false) return
    writingRef.current += 1
    Promise.allSettled(entries.map(([field, value]) => {
      try {
        return Promise.resolve(settings.set(field, value))
      } catch (error) {
        return Promise.reject(error)
      }
    })).finally(() => { writingRef.current = Math.max(0, writingRef.current - 1) })
  }
  const flushRef = React.useRef(flush)
  flushRef.current = flush
  React.useEffect(() => () => { flushRef.current?.() }, [])

  /** 更新一个或多个字段：本地预览立即更新，Host 写入防抖。 */
  const commit = (patch) => {
    const next = normalizeDiffAppearance({ ...formRef.current, ...patch })
    formRef.current = next
    setForm(next)
    for (const field of Object.keys(patch)) dirtyRef.current[field] = next[field]
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => flushRef.current?.(), 160)
  }

  const resetScheme = (scheme) => {
    commit({
      [scheme.added]: DIFF_APPEARANCE_DEFAULTS[scheme.added],
      [scheme.removed]: DIFF_APPEARANCE_DEFAULTS[scheme.removed],
      [scheme.opacity]: DIFF_APPEARANCE_DEFAULTS[scheme.opacity],
      [scheme.contrast]: DIFF_APPEARANCE_DEFAULTS[scheme.contrast],
    })
  }

  const row = (key, label, note, control) => React.createElement('label', {
    key, className: 'vsm-general-row vsm-diffapp-row',
  },
    React.createElement('span', { className: 'vsm-diffapp-label' },
      label,
      note ? React.createElement('small', { className: 'vsm-devform-note' }, note) : null),
    control)

  const schemeCard = (scheme) => {
    const palette = diffPaletteOf(form, scheme.id)
    const disabled = !writable
    return React.createElement('section', {
      key: scheme.id,
      className: 'vsm-diffapp-card',
      'data-diffapp-scheme': scheme.id,
    },
      React.createElement('header', { className: 'vsm-diffapp-head' },
        React.createElement('strong', null, scheme.title),
        React.createElement('button', {
          type: 'button',
          className: 'vsm-diffapp-reset',
          disabled,
          onClick: () => resetScheme(scheme),
        }, '恢复默认')),
      React.createElement('div', {
        className: 'vsm-diffapp-preview',
        style: { background: scheme.editorBg, color: scheme.editorFg },
      },
        React.createElement('div', { className: 'vsm-diffapp-line', style: { background: palette.addedLine } }, '+ 新增行示例'),
        React.createElement('div', { className: 'vsm-diffapp-line', style: { background: palette.removedLine } }, '− 删除行示例')),
      row('added', '新增行颜色', '十六进制颜色；默认随主题色盘。',
        React.createElement('span', { className: 'vsm-diffapp-color' },
          React.createElement('input', {
            type: 'color',
            value: form[scheme.added],
            disabled,
            onChange: (event) => commit({ [scheme.added]: event.target.value }),
          }),
          React.createElement('code', null, form[scheme.added]))),
      row('removed', '删除行颜色', '与新增行相互独立。',
        React.createElement('span', { className: 'vsm-diffapp-color' },
          React.createElement('input', {
            type: 'color',
            value: form[scheme.removed],
            disabled,
            onChange: (event) => commit({ [scheme.removed]: event.target.value }),
          }),
          React.createElement('code', null, form[scheme.removed]))),
      row('contrast', '对比度', '相对编辑器背景的强度：50% 更淡，100% 原色，200% 更强。',
        React.createElement('span', { className: 'vsm-diffapp-range' },
          React.createElement('input', {
            type: 'range',
            min: DIFF_CONTRAST_MIN,
            max: DIFF_CONTRAST_MAX,
            step: 1,
            value: form[scheme.contrast],
            disabled,
            onChange: (event) => commit({ [scheme.contrast]: Number(event.target.value) }),
          }),
          React.createElement('output', null, form[scheme.contrast] + '%'))),
      row('opacity', '透明度', '0% 完全透明，100% 完全不透明。',
        React.createElement('span', { className: 'vsm-diffapp-range' },
          React.createElement('input', {
            type: 'range',
            min: DIFF_OPACITY_MIN,
            max: DIFF_OPACITY_MAX,
            step: 1,
            value: form[scheme.opacity],
            disabled,
            onChange: (event) => commit({ [scheme.opacity]: Number(event.target.value) }),
          }),
          React.createElement('output', null, form[scheme.opacity] + '%'))))
  }

  return React.createElement('section', { className: 'vsm-panel' },
    React.createElement('h3', { className: 'vsm-panel-title' }, '差异外观'),
    React.createElement('div', { className: 'vsm-panel-body' },
      React.createElement('p', { className: 'vsm-devform-note' },
        '控制 DeepSeek Harness Code 审批视图中新增/删除行的背景。亮色与暗色主题分别保存；拖动滑块即时预览，停止操作后自动保存。'),
      !writable
        ? React.createElement('div', { className: 'vsm-mcp-empty' },
            snapshot?.status === 'loading' || !snapshot
              ? '设置正在加载…'
              : '设置服务当前不可写；修改只会应用到本页预览，刷新后会丢失。')
        : null,
      React.createElement('div', { className: 'vsm-diffapp-schemes' }, SCHEMES.map(schemeCard))))
}
