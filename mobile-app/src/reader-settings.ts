export type DiagramStyle = 'refined' | 'original'
export type ThemeMode = 'light' | 'dark'
export type ReaderTheme = ThemeMode | 'warm' | 'contrast' | 'pine-ink' | 'rose-pine-dawn' | 'tokyo-night-storm'
export type ThemePreference = ReaderTheme | 'system'
export const PRINT_FONT_SIZES = ['reader', '9', '10', '11', '12', '14'] as const
export type PrintFontSize = typeof PRINT_FONT_SIZES[number]
export type PrintStyle = 'plain' | 'theme'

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
  desktopShowReaderTools: boolean
  cacheLimitMb: 128 | 256 | 512
  desktopRecentDocuments: boolean
  desktopRestoreTabs: boolean
  printStyle: PrintStyle
  printFontSize: PrintFontSize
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
  desktopShowReaderTools: false,
  cacheLimitMb: 256,
  desktopRecentDocuments: true,
  desktopRestoreTabs: false,
  printStyle: 'plain',
  printFontSize: '11',
  librarySearchEnabled: true,
}

export const DESKTOP_LIGHT_THEMES = ['light', 'warm', 'pine-ink', 'rose-pine-dawn'] as const
export const DESKTOP_DARK_THEMES = ['dark', 'contrast', 'tokyo-night-storm'] as const
export const DESKTOP_THEMES: readonly ThemePreference[] = ['system', ...DESKTOP_LIGHT_THEMES, ...DESKTOP_DARK_THEMES]

export function readerThemeMode(theme: ReaderTheme): ThemeMode {
  return DESKTOP_DARK_THEMES.some((candidate) => candidate === theme) ? 'dark' : 'light'
}

export function nextThemePreference(current: ThemePreference, desktop = false): ThemePreference {
  const themes: readonly ThemePreference[] = desktop ? DESKTOP_THEMES : ['system', 'light', 'dark']
  return themes[(themes.indexOf(current) + 1) % themes.length]
}

export function themePreferenceLabel(theme: ThemePreference) {
  if (theme === 'system') return '跟随系统'
  if (theme === 'warm') return '暖纸'
  if (theme === 'contrast') return '高对比'
  if (theme === 'pine-ink') return '松风明月'
  if (theme === 'rose-pine-dawn') return 'Rosé Pine Dawn'
  if (theme === 'tokyo-night-storm') return 'Tokyo Night Storm'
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
