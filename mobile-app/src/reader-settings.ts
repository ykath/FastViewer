export type DiagramStyle = 'refined' | 'original'
export type ThemeMode = 'light' | 'dark'
export type ThemePreference = ThemeMode | 'system' | 'warm' | 'contrast'
export type ExternalResourcePolicy = 'block' | 'ask' | 'allowTrusted'

export type ReaderSettings = {
  themeMode: ThemePreference
  diagramStyle: DiagramStyle
  fontSizeLevel: number
  lineHeightLevel: number
  contentWidthLevel: number
  codeSizeLevel: number
  externalResourcePolicy: ExternalResourcePolicy
  immersiveTap: boolean
  rightEdgeToc: boolean
  doubleTapReset: boolean
  volumePageKeys: boolean
  readerToolbarY: number | null
  cacheLimitMb: 128 | 256 | 512
  desktopRecentDocuments: boolean
  desktopHtmlOpenWith: boolean
  desktopRestoreTabs: boolean
  librarySearchEnabled?: boolean
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  themeMode: 'system',
  diagramStyle: 'refined',
  fontSizeLevel: 2,
  lineHeightLevel: 1,
  contentWidthLevel: 1,
  codeSizeLevel: 1,
  externalResourcePolicy: 'block',
  immersiveTap: true,
  rightEdgeToc: true,
  doubleTapReset: true,
  volumePageKeys: false,
  readerToolbarY: null,
  cacheLimitMb: 256,
  desktopRecentDocuments: true,
  desktopHtmlOpenWith: false,
  desktopRestoreTabs: false,
  librarySearchEnabled: true,
}

export const DESKTOP_THEMES = ['system', 'light', 'dark', 'warm', 'contrast'] as const

export function nextThemePreference(current: ThemePreference, desktop = false): ThemePreference {
  const themes: readonly ThemePreference[] = desktop ? DESKTOP_THEMES : ['system', 'light', 'dark']
  return themes[(themes.indexOf(current) + 1) % themes.length]
}

export function themePreferenceLabel(theme: ThemePreference) {
  if (theme === 'system') return '跟随系统'
  if (theme === 'warm') return '暖纸'
  if (theme === 'contrast') return '高对比'
  return theme === 'light' ? '浅色' : '深色'
}

export function nextExternalPolicy(current: ExternalResourcePolicy): ExternalResourcePolicy {
  if (current === 'block') return 'ask'
  if (current === 'ask') return 'allowTrusted'
  return 'block'
}

export function externalPolicyLabel(policy: ExternalResourcePolicy) {
  if (policy === 'ask') return '每次询问'
  if (policy === 'allowTrusted') return '可信文件允许'
  return '默认阻止'
}
