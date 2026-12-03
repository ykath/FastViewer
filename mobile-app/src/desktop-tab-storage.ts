export const DESKTOP_TABS_KEY = 'lightpage.desktop-tabs.v1'

export function loadDesktopTabs() {
  try {
    const state = JSON.parse(localStorage.getItem(DESKTOP_TABS_KEY) ?? '{}')
    const ids = Array.isArray(state?.ids) ? state.ids.filter((id: unknown): id is string => typeof id === 'string') : []
    return { ids: [...new Set<string>(ids)], active: typeof state?.active === 'string' ? state.active : '' }
  } catch {
    return { ids: [], active: '' }
  }
}
