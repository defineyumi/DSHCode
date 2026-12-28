/**
 * Workbench navigation button + overlay drawer for DSH's official sidebar.
 *
 * The workbench hides the stock left navigation column (the file explorer is
 * now the left column), but the sidebar still owns session switching, new
 * session, workspaces, plugins, automations and account/settings entry points.
 * This button opens that same sidebar as an overlay above the workbench; the
 * sidebar itself is untouched, so every stock control keeps working.
 */
import React from 'react'

/** html attribute consumed by styles/workbench.css to show the sidebar as an overlay. */
export const NAV_ATTR = 'data-dsh-cursor-nav'

/** Toggle DSH's own sidebar through the layout service, falling back to its DOM control. */
function toggleOfficialSidebar(ctx: any): void {
  try {
    const layout = ctx?.get?.('layout')
    if (layout && typeof layout.toggleSidebar === 'function') {
      layout.toggleSidebar()
      return
    }
  } catch {
    // Fall through to the DOM control when the optional service is unavailable.
  }
  const toggle = document.querySelector('[data-slot="sidebar"] [data-sidebar-toggle]')
  if (toggle instanceof HTMLElement) toggle.click()
}

/** Whether DSH's stock sidebar currently renders its collapsed rail only. */
function officialSidebarCollapsed(): boolean {
  const slot = document.querySelector('[data-slot="sidebar"]')
  const root = slot?.firstElementChild ?? slot
  if (!(root instanceof Element)) return false
  return Array.from(root.classList).some((name) => /(?:^|_)collapsed$/.test(name))
}

/** Resolve the active DSH color scheme; the theme service is authoritative, the DOM is a fallback. */
function resolvedScheme(ctx: any): 'light' | 'dark' {
  try {
    const scheme = ctx?.get?.('theme')?.getTheme?.()?.active?.colorScheme
    if (scheme === 'light' || scheme === 'dark') return scheme
  } catch {
    // Fall through to the DOM marker.
  }
  return typeof document !== 'undefined' && document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
}

/** Header-leading slot contribution: official sidebar overlay + light/dark switch. */
export function WorkbenchNav(props: { ctx?: any }): React.ReactElement {
  const ctx = props?.ctx
  const [open, setOpen] = React.useState(false)
  const [scheme, setScheme] = React.useState<'light' | 'dark'>(() => resolvedScheme(ctx))
  const expandedByUs = React.useRef(false)

  // Keep the button in sync with the theme service (including changes made
  // from DSH's own Settings or another client).
  React.useEffect(() => {
    const theme = ctx?.get?.('theme')
    if (!theme || typeof theme.getTheme !== 'function') return undefined
    const sync = (): void => { setScheme(resolvedScheme(ctx)) }
    sync()
    const off = typeof ctx?.on === 'function' ? ctx.on('theme/change', sync) : undefined
    return () => { if (typeof off === 'function') off() }
  }, [ctx])

  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const root = document.documentElement
    if (!open) {
      root.removeAttribute(NAV_ATTR)
      return undefined
    }
    // Below the stock 1024px auto-collapse breakpoint DSH renders only the icon
    // rail, which cannot list Sessions. Expand it for the overlay; restore the
    // user's collapsed state when the overlay closes.
    if (officialSidebarCollapsed()) {
      toggleOfficialSidebar(ctx)
      expandedByUs.current = true
    }
    root.setAttribute(NAV_ATTR, 'open')
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    /*
     * 必须用 click（且延后一拍关闭浮层）而不是 pointerdown 立即关闭：
     * 账号/工作区等菜单是 portal，节点在 [data-slot="sidebar"] 之外。若在
     * pointerdown 捕获阶段就 setOpen(false)，浮层会先卸载，随后的 click 落到
     * 被布局重排后的别的元素上（实测点「设置」会丢失，设置页打不开）。
     * 捕获到 click 后延后到当前事件处理完再关闭，让菜单项的 onClick 先执行。
     */
    let closeTimer: number | undefined
    const onClickOutside = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[data-slot="sidebar"]')) return
      if (target.closest('[data-dsh-cursor-nav-toggle]')) return
      if (closeTimer !== undefined) window.clearTimeout(closeTimer)
      closeTimer = window.setTimeout(() => {
        closeTimer = undefined
        setOpen(false)
      }, 0)
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('click', onClickOutside, true)
    return () => {
      root.removeAttribute(NAV_ATTR)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('click', onClickOutside, true)
      if (closeTimer !== undefined) {
        window.clearTimeout(closeTimer)
        closeTimer = undefined
      }
      if (expandedByUs.current) {
        expandedByUs.current = false
        toggleOfficialSidebar(ctx)
      }
    }
  }, [open, ctx])

  const theme = ctx?.get?.('theme')
  const canToggle = Boolean(theme && typeof theme.getTheme === 'function' && typeof theme.setTheme === 'function')
  const toggleScheme = (): void => {
    if (!canToggle) return
    try {
      theme.setTheme(scheme === 'dark' ? 'light' : 'dark')
      setScheme(scheme === 'dark' ? 'light' : 'dark')
    } catch {
      // Theme writes are presentation only; keep the current page state.
    }
  }
  const themeLabel = scheme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'

  return (
    <div className="edrv-wb-headctl">
      <button
        type="button"
        className="edrv-wb-navbtn"
        data-dsh-cursor-nav-toggle="1"
        data-open={open ? 'true' : 'false'}
        aria-expanded={open}
        aria-label="会话、工作区与设置"
        title="会话、工作区与设置"
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
          <rect x="2" y="2.5" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.25" />
          <path d="M6 2.5v11" stroke="currentColor" strokeWidth="1.25" />
        </svg>
      </button>
      {canToggle ? (
        <button
          type="button"
          className="edrv-wb-themebtn"
          data-dsh-cursor-theme-toggle="1"
          data-scheme={scheme}
          aria-label={themeLabel}
          title={themeLabel}
          onClick={toggleScheme}
        >
          {scheme === 'dark' ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
              <circle cx="8" cy="8" r="2.8" stroke="currentColor" strokeWidth="1.25" />
              <path d="M8 1.5v1.7M8 12.8v1.7M1.5 8h1.7M12.8 8h1.7M3.4 3.4l1.2 1.2M11.4 11.4l1.2 1.2M12.6 3.4l-1.2 1.2M4.6 11.4l-1.2 1.2" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
              <path d="M13.1 9.7A5.5 5.5 0 0 1 6.3 2.9a5.6 5.6 0 1 0 6.8 6.8Z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
            </svg>
          )}
        </button>
      ) : null}
    </div>
  )
}
