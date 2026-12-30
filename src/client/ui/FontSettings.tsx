// @ts-nocheck
/**
 * dsh-cursorlike client — 设置页「字号」：DSHCode 界面字号 + 编辑器代码字号。
 *
 * 官方「文字大小」只影响 DSH 原生界面（右侧对话、官方面板）；DSHCode 的固定 px
 * 界面与 Monaco 编辑器需要独立调节。改动即时生效并自动保存：
 * - 界面字号：80%–140%（5% 步进），经 CSS 变量 `--edrv-ui-scale` 缩放插件全部字号；
 * - 代码字号：10–28px（1px 步进），默认跟随官方正文字号；点击「跟随官方」清除覆盖。
 * 偏好写入 `edrv.uiScale` / `edrv.codeFontSize`（localStorage + 全局界面状态镜像）。
 * 作者 ddj 2026年12月30号
 */
import React from 'react'
import '../styles/mcp.css'
import {
  CODE_FONT_MAX,
  CODE_FONT_MIN,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  readCodeFontSize,
  readUiScale,
  setCodeFontSize,
  setUiScale,
} from '../fontSettings.js'
import { officialEditorFont } from '../monaco/theme.js'

/** 以小步进按钮展示当前值的只读输出。 */
function Value({ children, title }) {
  return React.createElement('output', { className: 'vsm-font-value', title }, children)
}

/**
 * 「字号」设置子页。
 * @returns 设置面板元素
 */
export function FontSettings() {
  const [uiScale, setUiScaleState] = React.useState(() => readUiScale())
  const [codeSize, setCodeSizeState] = React.useState(() => readCodeFontSize())
  // 官方正文字号（body 上的 --dsh-content-font-size）；用于「跟随官方」文案与初始值。
  const officialSize = officialEditorFont().fontSize
  const effectiveCode = codeSize ?? officialSize
  const uiPercent = Math.round(uiScale * 100)

  const changeUi = (next) => setUiScaleState(setUiScale(next))
  const changeCode = (next) => setCodeSizeState(setCodeFontSize(next))
  const followOfficial = () => setCodeSizeState(setCodeFontSize(null))

  return React.createElement('section', { className: 'vsm-panel' },
    React.createElement('h3', { className: 'vsm-panel-title' }, '字号'),
    React.createElement('div', { className: 'vsm-panel-body' },
      React.createElement('div', { className: 'vsm-general-row vsm-font-row' },
        React.createElement('div', { className: 'vsm-font-label' },
          React.createElement('span', null, '界面字号'),
          React.createElement('small', { className: 'vsm-devform-note' },
            '调整 DSHCode 工作台（文件树、文件标签、待审文件条、状态栏、菜单与设置页）的文字大小。右侧对话由官方「文字大小」设置控制。')),
        React.createElement('div', { className: 'vsm-font-control' },
          React.createElement('button', {
            type: 'button', 'aria-label': '减小界面字号', title: '减小 5%',
            disabled: uiScale <= UI_SCALE_MIN,
            onClick: () => changeUi(uiPercent - 5),
          }, '−'),
          React.createElement('input', {
            type: 'range', min: Math.round(UI_SCALE_MIN * 100), max: Math.round(UI_SCALE_MAX * 100), step: 5,
            value: uiPercent, 'aria-label': '界面字号百分比',
            onChange: (event) => changeUi(Number(event.target.value) / 100),
          }),
          React.createElement('button', {
            type: 'button', 'aria-label': '增大界面字号', title: '增大 5%',
            disabled: uiScale >= UI_SCALE_MAX,
            onClick: () => changeUi(uiPercent + 5),
          }, '+'),
          React.createElement(Value, { title: '界面字号百分比' }, uiPercent + '%'),
          React.createElement('button', {
            type: 'button', title: '恢复默认界面字号',
            disabled: uiPercent === 100,
            onClick: () => changeUi(1),
          }, '恢复 100%'))),
      React.createElement('div', { className: 'vsm-general-row vsm-font-row' },
        React.createElement('div', { className: 'vsm-font-label' },
          React.createElement('span', null, '代码字号'),
          React.createElement('small', { className: 'vsm-devform-note' },
            'Monaco 编辑器与并排差异视图的文字大小。默认跟随官方「文字」字号（当前 ' + officialSize + 'px）；官方字号变化时自动跟随。')),
        React.createElement('div', { className: 'vsm-font-control' },
          React.createElement('button', {
            type: 'button', 'aria-label': '减小代码字号', title: '减小 1px',
            disabled: effectiveCode <= CODE_FONT_MIN,
            onClick: () => changeCode(effectiveCode - 1),
          }, '−'),
          React.createElement('input', {
            type: 'range', min: CODE_FONT_MIN, max: CODE_FONT_MAX, step: 1,
            value: effectiveCode, 'aria-label': '代码字号像素',
            onChange: (event) => changeCode(Number(event.target.value)),
          }),
          React.createElement('button', {
            type: 'button', 'aria-label': '增大代码字号', title: '增大 1px',
            disabled: effectiveCode >= CODE_FONT_MAX,
            onClick: () => changeCode(effectiveCode + 1),
          }, '+'),
          React.createElement(Value, { title: codeSize === null ? '跟随官方字号' : '自定义代码字号' },
            codeSize === null ? '跟随官方 ' + officialSize + 'px' : codeSize + 'px'),
          React.createElement('button', {
            type: 'button', title: '代码字号跟随官方「文字」字号',
            disabled: codeSize === null,
            onClick: followOfficial,
          }, '跟随官方'))),
      React.createElement('p', { className: 'vsm-font-hint' },
        '字号偏好自动保存，并随界面状态镜像在重启或换端口后恢复。'),
    ))
}
