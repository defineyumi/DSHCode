/**
 * 固定浏览器/桌面 App 窗口标题。
 * DSH 官方 layout 在会话切换时把 document.title 写成「<会话名> — DeepSeek Harness」，
 * 桌面 App 窗口标题栏因此跟着会话名变化。这里接管 <title>：
 * 初次立即写入固定标题，监听 title 文本与节点替换，DSH 每改一次就压回固定值。
 * @author ddj 2026年12月28号
 */

/** 桌面 App 窗口的固定标题。 */
export const FIXED_WINDOW_TITLE = 'DeepSeek Harness Code'

/**
 * 安装固定标题并监听 DSH 的后续改写。
 * @param title 固定标题（缺省 FIXED_WINDOW_TITLE）
 * @returns 注销函数（停止监听）
 */
export function installFixedWindowTitle(title: string = FIXED_WINDOW_TITLE): () => void {
  if (typeof document === 'undefined') return () => {}
  const enforce = (): void => {
    if (document.title !== title) document.title = title
  }
  enforce()
  if (typeof MutationObserver === 'undefined') return () => {}

  let titleEl: Element | null = null
  let titleObserver: MutationObserver | null = null
  /** 盯住当前 <title> 的文本变化；title 元素被替换时由 headObserver 重新绑定。 */
  const bindTitle = (): void => {
    const next = document.querySelector('title')
    if (next === titleEl) return
    titleObserver?.disconnect()
    titleEl = next
    if (!next) return
    titleObserver = new MutationObserver(enforce)
    titleObserver.observe(next, { childList: true, characterData: true, subtree: true })
  }
  const headObserver = new MutationObserver(() => {
    bindTitle()
    enforce()
  })
  const root = document.head || document.documentElement
  if (root) headObserver.observe(root, { childList: true })
  bindTitle()
  enforce()
  return () => {
    headObserver.disconnect()
    titleObserver?.disconnect()
    titleObserver = null
    titleEl = null
  }
}
