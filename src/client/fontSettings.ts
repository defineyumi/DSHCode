/**
 * dsh-cursorlike client — DSHCode 自己的字号设置（界面字号 / 代码字号）。
 *
 * 官方「文字大小」只作用于 DSH 原生界面（右侧对话等）；DSHCode 工作台的
 * 固定 px 字号与 Monaco 编辑器需要独立控制，因此提供两项偏好：
 * - 界面字号：0.8–1.4（80%–140%），写 documentElement 的 `--edrv-ui-scale`，
 *   插件样式里的字号统一经 `calc(Npx * var(--edrv-ui-scale, 1))` 缩放；
 * - 代码字号：10–28px，null 表示跟随官方 `--dsh-content-font-size`。
 *
 * 两项偏好都存 localStorage（`edrv.*`），由界面状态镜像写入用户级 global
 * 分区，换端口/重启后仍能恢复；写入后会广播 `edrv:font-change`，由客户端入口
 * 实时应用并刷新已挂载的 Monaco 编辑器。纯归一化函数与存储分离，可在 node 单测。
 * 作者 ddj 2026年12月30号
 */

/** 界面字号 localStorage 键（全局、不随工作区变化）。 */
export const UI_SCALE_KEY = 'edrv.uiScale'
/** 代码字号 localStorage 键（全局、不随工作区变化）。 */
export const CODE_FONT_SIZE_KEY = 'edrv.codeFontSize'
/** 字号偏好变更事件：设置页写入后广播，客户端入口据此即时应用。 */
export const FONT_CHANGE_EVENT = 'edrv:font-change'

/** 界面字号默认值（100%）。 */
export const UI_SCALE_DEFAULT = 1
/** 界面字号下限（80%）。 */
export const UI_SCALE_MIN = 0.8
/** 界面字号上限（140%）。 */
export const UI_SCALE_MAX = 1.4
/** 界面字号步进（5%）。 */
export const UI_SCALE_STEP = 0.05

/** 代码字号下限（px）。 */
export const CODE_FONT_MIN = 10
/** 代码字号上限（px）。 */
export const CODE_FONT_MAX = 28
/** 代码字号步进（px）。 */
export const CODE_FONT_STEP = 1

/**
 * 归一化界面字号：非法/缺失回落默认值，夹到上下限并按 5% 四舍五入到步进。
 * @author ddj 2026年12月30号
 * @param raw 存储值或滑块值（数字/字符串）
 * @returns 0.8–1.4 之间的两位小数
 */
export function normalizeUiScale(raw: unknown): number {
  const value = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN)
  if (!Number.isFinite(value) || value <= 0) return UI_SCALE_DEFAULT
  const stepped = Math.round(value / UI_SCALE_STEP) * UI_SCALE_STEP
  const clamped = Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, stepped))
  return Number(clamped.toFixed(2))
}

/**
 * 归一化代码字号：空值/非法/“跟随官方”标记返回 null；合法值取整并夹到 10–28px。
 * @author ddj 2026年12月30号
 * @param raw 存储值或滑块值
 * @returns 整数 px，或 null 表示跟随官方
 */
export function normalizeCodeFontSize(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (text === '' || /^(auto|official|follow|inherit)$/i.test(text)) return null
  }
  const value = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.min(CODE_FONT_MAX, Math.max(CODE_FONT_MIN, Math.round(value)))
}

/** 取可用的 localStorage（隐私模式/禁用存储时返回 null，不影响设置页交互）。 */
function storageOrNull(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * 读取已保存的界面字号（缺失/损坏回落到 100%）。
 * @author ddj 2026年12月30号
 * @returns 归一化后的界面字号
 */
export function readUiScale(): number {
  try {
    return normalizeUiScale(storageOrNull()?.getItem(UI_SCALE_KEY))
  } catch {
    return UI_SCALE_DEFAULT
  }
}

/**
 * 读取已保存的代码字号；null 表示跟随官方（没有覆盖）。
 * @author ddj 2026年12月30号
 * @returns 整数 px 或 null
 */
export function readCodeFontSize(): number | null {
  try {
    return normalizeCodeFontSize(storageOrNull()?.getItem(CODE_FONT_SIZE_KEY))
  } catch {
    return null
  }
}

/**
 * 把界面字号写入 documentElement 的 `--edrv-ui-scale`，供插件 CSS 缩放字号。
 * 同时应用到 DSHCode 工作台与设置页（变量定义在文档根，可跨 portal 继承）。
 * @author ddj 2026年12月30号
 * @param scale 界面字号（自动归一化）
 * @returns 实际应用的归一化字号
 */
export function applyUiScale(scale: unknown): number {
  const next = normalizeUiScale(scale)
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      const style = document.documentElement.style
      const text = String(next)
      if (style.getPropertyValue('--edrv-ui-scale') !== text) style.setProperty('--edrv-ui-scale', text)
    }
  } catch {
    /* 没有文档样式时静默降级 */
  }
  return next
}

/**
 * 应用本地保存的界面字号（启动与水合完成时调用）。
 * @author ddj 2026年12月30号
 * @returns 实际应用的归一化字号
 */
export function applyStoredUiScale(): number {
  return applyUiScale(readUiScale())
}

/** 广播字号偏好变更（设置页写入后调用，让已挂载编辑器与界面即时刷新）。 */
export function notifyFontChange(): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(FONT_CHANGE_EVENT))
  } catch {
    /* 无窗口环境忽略 */
  }
}

/**
 * 保存并应用界面字号。
 * @author ddj 2026年12月30号
 * @param value 新值（自动归一化）
 * @returns 实际保存的归一化字号
 */
export function setUiScale(value: unknown): number {
  const next = normalizeUiScale(value)
  try {
    if (next === UI_SCALE_DEFAULT) storageOrNull()?.removeItem(UI_SCALE_KEY)
    else storageOrNull()?.setItem(UI_SCALE_KEY, String(next))
  } catch {
    /* 存储不可用时仅当前窗口生效 */
  }
  applyUiScale(next)
  notifyFontChange()
  return next
}

/**
 * 保存代码字号；传 null 表示跟随官方并删除覆盖。
 * @author ddj 2026年12月30号
 * @param value 新值或 null
 * @returns 实际保存的整数 px 或 null
 */
export function setCodeFontSize(value: unknown): number | null {
  const next = normalizeCodeFontSize(value)
  try {
    if (next === null) storageOrNull()?.removeItem(CODE_FONT_SIZE_KEY)
    else storageOrNull()?.setItem(CODE_FONT_SIZE_KEY, String(next))
  } catch {
    /* 存储不可用时仅当前窗口生效 */
  }
  notifyFontChange()
  return next
}
