import { Fragment, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Archive, ArrowLeft, BookOpen, FileCode2, FolderOpen, Moon, Printer, Search, ShieldCheck, SlidersHorizontal, Sun, X } from 'lucide-react'
import { readPerformanceMetrics } from './performance-metrics'
import {
  DEFAULT_READER_SETTINGS,
  DESKTOP_LIGHT_THEMES,
  DESKTOP_DARK_THEMES,
  PRINT_FONT_SIZES,
  externalPolicyLabel,
  nextExternalPolicy,
  nextThemePreference,
  themePreferenceLabel,
} from './reader-settings'
import type { PrintFontSize, PrintStyle, ReaderSettings, ReaderTheme, ThemeMode, ThemePreference } from './reader-settings'
import MermaidDiagram from './MermaidDiagram'
import { clearNativeRegenerableCache, formatStorageBytes, getNativeStorageStatus } from './native-storage'
import type { NativeStorageStatus } from './native-storage'
import { desktopPlatform } from './desktop-platform'
import type { ExternalOpenMode } from './desktop-platform'
import { version } from '../package.json'



type Props = {
  settings: ReaderSettings
  resolvedTheme: ThemeMode
  displayTheme?: ReaderTheme
  onReturnToReader?: () => void
  onSetSettings: (settings: ReaderSettings) => void
  searchIndexBytes?: number
  onRebuildSearchIndex?: () => void
  onClearSearchIndex?: () => void
}

export default function SettingsPage({ settings, resolvedTheme, displayTheme = resolvedTheme, onReturnToReader, onSetSettings, searchIndexBytes = 0, onRebuildSearchIndex, onClearSearchIndex }: Props) {
  const [category, setCategory] = useState('appearance')
  const categories = [
    { id: 'appearance', name: '外观', Icon: Sun },
    { id: 'reading', name: '阅读排版', Icon: BookOpen },
    { id: 'files', name: '文件与启动', Icon: FolderOpen },
    { id: 'print', name: '打印', Icon: Printer },
    { id: 'privacy', name: '隐私与存储', Icon: ShieldCheck },
  ]
  const [infoSheet, setInfoSheet] = useState<'help' | 'privacy' | 'performance' | 'storage' | 'search' | null>(null)
  const [storageStatus, setStorageStatus] = useState<NativeStorageStatus | null>(null)
  const [clearingStorage, setClearingStorage] = useState(false)
  const [externalOpenMode, setExternalOpenMode] = useState<ExternalOpenMode>('currentWindow')
  const [openModeReady, setOpenModeReady] = useState(false)
  const [savingOpenMode, setSavingOpenMode] = useState(false)
  const [openModeError, setOpenModeError] = useState('')
  const isDesktop = desktopPlatform.isDesktop()
  const performanceMetrics = readPerformanceMetrics().slice(-20).reverse()
  useEffect(() => {
    if (!isDesktop) return
    let disposed = false
    const refresh = () => {
      void desktopPlatform.getExternalOpenMode().then((mode) => {
        if (disposed) return
        setExternalOpenMode(mode)
        setOpenModeReady(true)
        setOpenModeError('')
      }).catch(() => {
        if (!disposed) setOpenModeError('无法读取打开方式，请重新进入设置重试。')
      })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { disposed = true; window.removeEventListener('focus', refresh) }
  }, [isDesktop])
  useEffect(() => {
    if (infoSheet !== 'storage') return
    void getNativeStorageStatus().then(setStorageStatus).catch(() => setStorageStatus(null))
  }, [infoSheet])
  const renderThemeOption = (theme: ThemePreference) => <button
    key={theme}
    type="button"
    aria-pressed={settings.themeMode === theme}
    onClick={() => onSetSettings({ ...settings, themeMode: theme })}
  ><span data-theme={theme} className={`theme-swatch swatch-${theme}`} aria-hidden="true">Aa</span>{themePreferenceLabel(theme)}</button>
  const settingsGroups = {
    appearance: <>
      {isDesktop ? (
        <div className="windows-appearance">
          <div className="windows-theme-options" role="group" aria-label="阅读主题">
            {renderThemeOption('system')}
            <h3>浅色</h3>
            {DESKTOP_LIGHT_THEMES.map(renderThemeOption)}
            <h3>深色</h3>
            {DESKTOP_DARK_THEMES.map(renderThemeOption)}
          </div>
          <div className="windows-reading-preview" aria-label="阅读主题预览">
            <div className="preview-caption"><strong>阅读预览</strong><span>{themePreferenceLabel(displayTheme)}</span></div>
            <div className="reader-content preview-body">
              <h3>Markdown 阅读示例</h3>
              <p>使用 <code>Ctrl + O</code> 打开文件。<span className="preview-link">链接示例</span></p>
              <blockquote>记录一次阅读发现。</blockquote>
              <pre><code><span className="hljs-keyword">const</span>{' title = '}<span className="hljs-string">"阅读笔记"</span></code></pre>
              <table><thead><tr><th scope="col">文件</th><th scope="col">章节</th></tr></thead><tbody><tr><td>阅读笔记</td><td>快速开始</td></tr></tbody></table>
              <MermaidDiagram source={'flowchart LR\n A[打开文档] --> B[查找章节]'} themeMode={displayTheme} diagramStyle={settings.diagramStyle} />
            </div>
          </div>
        </div>
      ) : (
        <SettingRow icon={resolvedTheme === 'light' ? <Sun size={19} /> : <Moon size={19} />} title="阅读主题" description="跟随系统、浅色和深色即时切换" value={themePreferenceLabel(settings.themeMode)} onClick={() => onSetSettings({ ...settings, themeMode: nextThemePreference(settings.themeMode) })} />
      )}
    </>,
    reading: <>
        <SettingRow icon={<BookOpen size={19} />} title="Mermaid 图表样式" description="切换流程图、时序图和状态图的精致与原始样式" value={settings.diagramStyle === 'original' ? '原始' : '精致'} onClick={() => onSetSettings({ ...settings, diagramStyle: settings.diagramStyle === 'original' ? 'refined' : 'original' })} />
        <SettingRow icon={<SlidersHorizontal size={19} />} title="字号档位" description={isDesktop ? '点击切换正文字号' : '阅读页可通过 A- / A+ 调整'} value={`${settings.fontSizeLevel + 1}/5`} onClick={isDesktop ? () => onSetSettings({ ...settings, fontSizeLevel: (settings.fontSizeLevel + 1) % 5 }) : undefined} />
        {isDesktop && <SettingRow icon={<SlidersHorizontal size={19} />} title="显示阅读浮动球" description="在正文右侧显示阅读工具，可拖动调整位置" value={settings.desktopShowReaderTools ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, desktopShowReaderTools: !settings.desktopShowReaderTools })} />}
        <SettingRow icon={<SlidersHorizontal size={19} />} title="正文行高" description="紧凑、标准和宽松三档" value={['紧凑', '标准', '宽松'][settings.lineHeightLevel] ?? '标准'} onClick={() => onSetSettings({ ...settings, lineHeightLevel: (settings.lineHeightLevel + 1) % 3 })} />
        <SettingRow icon={<SlidersHorizontal size={19} />} title="内容宽度" description="窄栏、标准和铺满三档" value={['窄栏', '标准', '铺满'][settings.contentWidthLevel] ?? '标准'} onClick={() => onSetSettings({ ...settings, contentWidthLevel: (settings.contentWidthLevel + 1) % 3 })} />
        <SettingRow icon={<FileCode2 size={19} />} title="代码字号" description="独立调整代码块显示大小" value={['小', '标准', '大'][settings.codeSizeLevel] ?? '标准'} onClick={() => onSetSettings({ ...settings, codeSizeLevel: (settings.codeSizeLevel + 1) % 3 })} />
        <SettingRow icon={<BookOpen size={19} />} title="点击沉浸阅读" description="点击正文空白区域隐藏或显示工具栏" value={settings.immersiveTap ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, immersiveTap: !settings.immersiveTap })} />
        <SettingRow icon={<BookOpen size={19} />} title="右侧目录触发条" description="显示阅读区右侧的目录显隐按钮" value={settings.rightEdgeToc ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, rightEdgeToc: !settings.rightEdgeToc })} />
        <SettingRow icon={<BookOpen size={19} />} title="双击恢复排版" description="双击正文空白区域恢复标准字号和宽度" value={settings.doubleTapReset ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, doubleTapReset: !settings.doubleTapReset })} />
        {!isDesktop && <SettingRow icon={<BookOpen size={19} />} title="音量键翻页" description="阅读时使用音量键向上或向下翻页" value={settings.volumePageKeys ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, volumePageKeys: !settings.volumePageKeys })} />}
      {isDesktop && <button className="secondary-action windows-setting-reset" type="button" onClick={() => onSetSettings({
        ...settings,
        fontSizeLevel: DEFAULT_READER_SETTINGS.fontSizeLevel,
        lineHeightLevel: DEFAULT_READER_SETTINGS.lineHeightLevel,
        contentWidthLevel: DEFAULT_READER_SETTINGS.contentWidthLevel,
        codeSizeLevel: DEFAULT_READER_SETTINGS.codeSizeLevel,
        diagramStyle: DEFAULT_READER_SETTINGS.diagramStyle,
        desktopShowReaderTools: DEFAULT_READER_SETTINGS.desktopShowReaderTools,
      })}>恢复阅读默认设置</button>}
    </>,
    files: <>
      {isDesktop && <SettingRow icon={<BookOpen size={19} />} title="启动时恢复上次标签" description="重新打开主窗口时恢复文档标签和阅读位置" value={settings.desktopRestoreTabs ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, desktopRestoreTabs: !settings.desktopRestoreTabs })} />}
        {isDesktop && <SettingRow icon={<BookOpen size={19} />} title="Windows 最近文档" description="将成功打开的本地文件加入系统最近文档" value={settings.desktopRecentDocuments ? '开启' : '关闭'} onClick={() => onSetSettings({ ...settings, desktopRecentDocuments: !settings.desktopRecentDocuments })} />}
        {isDesktop && <SettingRow icon={<BookOpen size={19} />} title="双击文件打开方式" description="从资源管理器打开文件时，使用最近活动的阅读窗口或新建窗口；默认使用当前窗口" value={!openModeReady ? '读取中…' : savingOpenMode ? '保存中…' : externalOpenMode === 'newWindow' ? '新窗口' : '当前窗口'} disabled={!openModeReady || savingOpenMode} onClick={() => {
          const mode = externalOpenMode === 'currentWindow' ? 'newWindow' : 'currentWindow'
          setSavingOpenMode(true)
          setOpenModeError('')
          void desktopPlatform.setExternalOpenMode(mode).then(() => setExternalOpenMode(mode)).catch(() => {
            setOpenModeError('保存失败，打开方式未更改，请重试。')
          }).finally(() => setSavingOpenMode(false))
        }} />}
        {isDesktop && openModeError && <p role="alert">{openModeError}</p>}
        <SettingRow icon={<BookOpen size={19} />} title="使用帮助" description={isDesktop ? "文档打开与导出说明" : "文件打开、安全权限与导出说明"} value="查看" onClick={() => setInfoSheet('help')} />
        <SettingRow icon={<FileCode2 size={19} />} title="性能诊断" description="仅保存在本机的最近耗时记录" value={`${performanceMetrics.length} 条`} onClick={() => setInfoSheet('performance')} />
        <SettingRow icon={<FileCode2 size={19} />} title="版本" description={isDesktop ? "轻页 Markdown 阅读器" : "轻页 Markdown / HTML 阅读器"} value={version} />
    </>,
    print: isDesktop && <>
      <label className="setting-row">
        <span className="setting-icon"><Printer size={19} /></span>
        <span className="setting-copy"><span className="setting-title">打印样式</span><span className="setting-description">普通打印使用白底。跟随主题会将主题背景延伸至页边距。</span></span>
        <select aria-label="打印样式" className="windows-setting-select" value={settings.printStyle}
          onChange={(event) => onSetSettings({ ...settings, printStyle: event.target.value as PrintStyle })}>
          <option value="plain">普通打印（默认）</option>
          <option value="theme">跟随阅读主题</option>
        </select>
      </label>
      <label className="setting-row">
        <span className="setting-icon"><SlidersHorizontal size={19} /></span>
        <span className="setting-copy"><span className="setting-title">打印字号</span><span className="setting-description">可单独设置 PDF 和打印的正文字号。</span></span>
        <select aria-label="打印字号" className="windows-setting-select" value={settings.printFontSize}
          onChange={(event) => onSetSettings({ ...settings, printFontSize: event.target.value as PrintFontSize })}>
          {PRINT_FONT_SIZES.map((size) => <option key={size} value={size}>{size === 'reader' ? '跟随阅读字号' : size + ' pt'}</option>)}
        </select>
      </label>
    </>,
    privacy: <>
        {!isDesktop && <SettingRow icon={<ShieldCheck size={19} />} title="HTML 外部资源" description="控制远程图片、样式和字体的加载" value={externalPolicyLabel(settings.externalResourcePolicy)} onClick={() => onSetSettings({ ...settings, externalResourcePolicy: nextExternalPolicy(settings.externalResourcePolicy) })} />}
        <SettingRow icon={<Archive size={19} />} title="可再生缓存上限" description="解压目录、渲染缓存和缩略图采用 LRU 清理" value={`${settings.cacheLimitMb} MB`} onClick={() => onSetSettings({ ...settings, cacheLimitMb: settings.cacheLimitMb === 128 ? 256 : settings.cacheLimitMb === 256 ? 512 : 128 })} />
        <SettingRow icon={<Archive size={19} />} title="存储空间" description="查看耐久数据、缓存、外部打开队列和剩余空间" value="查看" onClick={() => setInfoSheet('storage')} />
        {!isDesktop && <SettingRow icon={<ShieldCheck size={19} />} title="HTML 安全沙盒" description="默认禁用脚本、自动跳转和自动下载" value="启用" />}
        <SettingRow icon={<Archive size={19} />} title="本地文件库" description="保存到 App 内的文件仅保存在本机" value="本地" />
        <SettingRow icon={<Search size={19} />} title="全文搜索" description="在文件库和固定目录中搜索正文" value={settings.librarySearchEnabled === false ? '关闭' : '开启'} onClick={() => onSetSettings({ ...settings, librarySearchEnabled: settings.librarySearchEnabled === false })} />
        <SettingRow icon={<Search size={19} />} title="全文索引" description="查看占用、重建或清理本地正文索引" value={formatStorageBytes(searchIndexBytes)} onClick={() => setInfoSheet('search')} />
        <SettingRow icon={<ShieldCheck size={19} />} title="隐私说明" description="文档默认仅在本机处理，不自动上传" value="查看" onClick={() => setInfoSheet('privacy')} />
    </>,
  }
  return (
    <section className={`page page-settings${isDesktop ? ' windows-settings-page' : ''}`} aria-label="设置">
      <header className="simple-header">
        <div>{!isDesktop && <p className="eyebrow">Settings</p>}<h1>设置</h1></div>
        {onReturnToReader && <button className="secondary-action" type="button" onClick={onReturnToReader}><ArrowLeft size={16} />返回阅读</button>}
      </header>
      {isDesktop ? <div className="windows-settings-layout">
        <nav className="windows-sections" aria-label="设置分类">{categories.map(({ id, name, Icon }) => (
          <button key={id} type="button" aria-current={category === id ? 'true' : undefined} onClick={() => setCategory(id)}><Icon size={16} />{name}</button>
        ))}</nav>
        <section className="settings-list windows-settings-content" aria-label={categories.find(({ id }) => id === category)?.name}>
          <h2>{categories.find(({ id }) => id === category)?.name}</h2>
          {settingsGroups[category as keyof typeof settingsGroups]}
        </section>
      </div> : <section className="settings-list">{Object.entries(settingsGroups).map(([id, items]) => <Fragment key={id}>{items}</Fragment>)}</section>}
      {infoSheet === 'search' && (
        <Sheet title="全文索引" onClose={() => setInfoSheet(null)}>
          <p className="sheet-description">当前索引约 {formatStorageBytes(searchIndexBytes)}。正文索引只保存在本机，单篇上限 2 MB。</p>
          <button className="primary-action compact" type="button" onClick={onRebuildSearchIndex}>重建全文索引</button>
          <button className="primary-action compact" type="button" onClick={onClearSearchIndex}>清理全文索引</button>
        </Sheet>
      )}
      {infoSheet === 'help' && <InfoSheet title="使用帮助" onClose={() => setInfoSheet(null)}>{isDesktop ? <p>可从首页或资源管理器打开 Markdown 文件和 ZIP 文档包。10 MB 以上文档默认进入源码模式。</p> : <><p>可从首页、文件管理器或其他 App 打开 Markdown、HTML、ZIP 与 RAR；10 MB 以上文件默认进入源码模式。</p><p>HTML 默认禁用脚本、表单、弹窗和远程资源。同目录图片与 CSS 可在当前文件的“HTML 权限”中授权。</p></>}<p>文件菜单支持真实 PDF、原始文件，以及当前区域、全文或分页图片导出。</p></InfoSheet>}
      {infoSheet === 'privacy' && <InfoSheet title="隐私说明" onClose={() => setInfoSheet(null)}><p>文档正文、原始字节、阅读位置与搜索内容默认仅保存在本机，不会自动上传。</p><p>远程 HTML 资源仅在你明确允许时加载；外部链接、系统分享和目录授权均由你主动触发。</p><p>删除记录会清理正文与对应资源缓存；本地性能日志不包含文档正文。</p></InfoSheet>}
      {infoSheet === 'performance' && (
        <Sheet title="本地性能诊断" onClose={() => setInfoSheet(null)}>
          <p className="sheet-description">只记录操作名称、耗时和文件规模，不含文档正文，也不会自动发送。</p>
          <div className="metric-list">
            {performanceMetrics.length === 0 ? <p className="sheet-description">暂无记录。打开、搜索或导出文档后会显示在这里。</p> : performanceMetrics.map((metric) => <div key={`${metric.recordedAt}-${metric.name}`}><strong>{performanceMetricLabel(metric.name)}</strong><span>{metric.durationMs.toFixed(1)} ms</span></div>)}
          </div>
        </Sheet>
      )}
      {infoSheet === 'storage' && (
        <Sheet title="存储空间" onClose={() => setInfoSheet(null)}>
          {!storageStatus ? <p className="sheet-description">当前平台不支持存储统计，或统计暂时不可用。</p> : (
            <div className="metric-list">
              <div><strong>耐久数据</strong><span>{formatStorageBytes(storageStatus.durableBytes)}</span></div>
              <div><strong>可再生缓存</strong><span>{formatStorageBytes(storageStatus.regenerableBytes)}</span></div>
              <div><strong>外部打开队列</strong><span>{formatStorageBytes(storageStatus.openQueueBytes)}</span></div>
              <div><strong>分享临时文件</strong><span>{formatStorageBytes(storageStatus.shareBytes)}</span></div>
              <div><strong>设备剩余空间</strong><span>{formatStorageBytes(storageStatus.freeBytes)}</span></div>
            </div>
          )}
          <button className="primary-action compact" type="button" disabled={!storageStatus || clearingStorage} onClick={() => {
            setClearingStorage(true)
            void clearNativeRegenerableCache(settings.cacheLimitMb)
              .then(setStorageStatus)
              .finally(() => setClearingStorage(false))
          }}>{clearingStorage ? '清理中…' : '仅清理可再生缓存'}</button>
        </Sheet>
      )}
    </section>
  )
}

function SettingRow({ icon, title, description, value, onClick, disabled }: { icon: ReactNode; title: string; description: string; value: string; onClick?: () => void; disabled?: boolean }) {
  const Component = onClick ? 'button' : 'div'
  return <Component className="setting-row" type={onClick ? 'button' : undefined} onClick={onClick} disabled={onClick ? disabled : undefined}><span className="setting-icon">{icon}</span><span className="setting-copy"><span className="setting-title">{title}</span><span className="setting-description">{description}</span></span><span className="setting-value">{value}</span></Component>
}

function InfoSheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <Sheet title={title} onClose={onClose}><div className="info-copy">{children}</div></Sheet>
}

function Sheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  return <div className="sheet-backdrop" role="presentation" onClick={onClose}><section className="sheet" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}><header className="sheet-header"><h2>{title}</h2><button className="icon-button" type="button" onClick={onClose} aria-label="关闭"><X size={18} /></button></header>{children}</section></div>
}

function performanceMetricLabel(name: string) {
  if (name === 'file-open') return '文件打开计算'
  if (name === 'document-search') return '文内搜索计算'
  if (name === 'image-export') return '图片导出'
  if (name === 'pdf-export') return 'PDF 导出'
  return name
}
