import { Check, Copy, Maximize2, Minus, Plus, X } from 'lucide-react'
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import type React from 'react'
import { createPortal } from 'react-dom'
import type { DiagramStyle, ReaderTheme } from './reader-settings'
import { renderMermaidSvg } from './mermaid-renderer'
import type { DiagramKind } from './mermaid-renderer'
import { EagerMermaidContext } from './mermaid-context'
import { readSvgDimensions } from './mermaid-image'

type MermaidDiagramProps = {
  source: string
  themeMode: ReaderTheme
  diagramStyle: DiagramStyle
}

type DiagramState =
  | { status: 'loading' }
  | { status: 'ready'; svg: string; kind: DiagramKind; appearance: 'refined' | 'original' | 'fallback' }
  | { status: 'error'; message: string }

const diagramTitles: Record<DiagramKind, string> = { flowchart: '流程图', sequence: '时序图', state: '状态图', other: '图表' }

export default function MermaidDiagram({ source, themeMode, diagramStyle }: MermaidDiagramProps) {
  const eager = useContext(EagerMermaidContext)
  const reactId = useId()
  const figureRef = useRef<HTMLElement>(null)
  const renderHostRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<DiagramState>({ status: 'loading' })
  const [eligible, setEligible] = useState(eager)
  const [viewerOpen, setViewerOpen] = useState(false)
  const svg = state.status === 'ready' ? state.svg : undefined
  const svgMarkup = useMemo(() => ({ __html: svg ?? '' }), [svg])
  const diagramTitle = state.status === 'ready' ? diagramTitles[state.kind] : '图表'
  const diagramId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  useEffect(() => {
    if (eager) {
      setEligible(true)
      return undefined
    }
    const figure = figureRef.current
    if (!figure || typeof IntersectionObserver === 'undefined') {
      setEligible(true)
      return undefined
    }
    const markEligible = () => {
      const bounds = figure.getBoundingClientRect()
      const reader = figure.closest<HTMLElement>('.page-reader')
      const viewport = reader?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight }
      if (bounds.bottom >= viewport.top - 800 && bounds.top <= viewport.bottom + 800) setEligible(true)
    }
    const reader = figure.closest<HTMLElement>('.page-reader')
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setEligible(true)
        observer.disconnect()
      }
    }, { root: reader ?? null, rootMargin: '800px 0px' })
    observer.observe(figure)
    reader?.addEventListener('scroll', markEligible, { passive: true })
    window.addEventListener('scroll', markEligible, { passive: true })
    window.addEventListener('resize', markEligible)
    const frame = window.requestAnimationFrame(markEligible)
    // WebView2 may skip intersection callbacks for a subtree attached during the
    // same layout pass. Never leave a valid diagram as a permanent placeholder.
    const fallback = window.setTimeout(() => setEligible(true), 1_000)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(fallback)
      observer.disconnect()
      reader?.removeEventListener('scroll', markEligible)
      window.removeEventListener('scroll', markEligible)
      window.removeEventListener('resize', markEligible)
    }
  }, [eager])

  useEffect(() => {
    if (!eligible) return undefined
    let cancelled = false
    const renderHost = renderHostRef.current
    setState({ status: 'loading' })

    const render = async () => {
      if (!renderHost || cancelled) return
      try {
        const result = await renderMermaidSvg(source, themeMode, diagramStyle, diagramId, renderHost, () => cancelled)
        if (!cancelled) setState({ status: 'ready', ...result })
      } catch (error) {
        if (!cancelled) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : '无法解析 Mermaid 图表',
          })
        }
      } finally {
        renderHost.replaceChildren()
      }
    }

    void render()
    return () => {
      cancelled = true
    }
  }, [diagramId, diagramStyle, eligible, source, themeMode])

  const openViewer = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (document.documentElement.dataset.runtime !== 'desktop') return
    setViewerOpen(true)
  }

  return (<>
    <figure
      ref={figureRef}
      className="mermaid-diagram"
      data-search-exclude="true"
      data-mermaid-source={source}
      data-diagram-kind={state.status === 'ready' ? state.kind : undefined}
      data-diagram-appearance={state.status === 'ready' ? state.appearance : undefined}
      data-render-status={!eligible ? 'pending' : state.status}
    >
      <div ref={renderHostRef} className="mermaid-render-host" aria-hidden="true" />
      {!eligible && <div className="mermaid-status" role="status">图表将在接近视口时绘制</div>}
      {eligible && state.status === 'loading' && (
        <div className="mermaid-status" role="status">正在绘制图表...</div>
      )}
      {state.status === 'ready' && (<>
        <div className="mermaid-actions" data-reader-control data-html2canvas-ignore="true">
          <button type="button" onClick={() => setViewerOpen(true)}>查看大图</button>
        </div>
        <div
          className="mermaid-svg"
          role="img"
          aria-label={`Mermaid ${diagramTitle}`}
          title="双击放大查看"
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={openViewer}
          dangerouslySetInnerHTML={svgMarkup}
        />
      </>)}
      {state.status === 'ready' && state.appearance === 'fallback' && (
        <p className="mermaid-fallback" role="status">已使用原始样式显示此图</p>
      )}
      {state.status === 'error' && (
        <div className="mermaid-error" role="alert">
          <strong>图表绘制失败</strong>
          <span>{state.message}</span>
          <pre><code>{source}</code></pre>
        </div>
      )}
    </figure>
    {viewerOpen && state.status === 'ready' && createPortal(
      <MermaidZoomViewer svg={state.svg} title={diagramTitle} onClose={() => setViewerOpen(false)} />,
      document.body,
    )}
  </>)
}

function MermaidZoomViewer({ svg, title, onClose }: { svg: string; title: string; onClose: () => void }) {
  const viewerId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const viewerSvg = useMemo(() => namespaceSvg(svg, `zoom-${viewerId}-`), [svg, viewerId])
  const naturalSize = useMemo(() => readSvgDimensions(svg), [svg])
  const [actualSize, setActualSize] = useState(false)
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    height: typeof window === 'undefined' ? 720 : window.innerHeight,
  }))
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle')
  const [copyError, setCopyError] = useState('')
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const dragRef = useRef({ active: false, pointerId: -1, startX: 0, startY: 0, originX: 0, originY: 0 })
  const fitSize = useMemo(
    () => fitSvgIntoViewport(naturalSize.width / naturalSize.height, viewport.width, viewport.height),
    [naturalSize, viewport.height, viewport.width],
  )
  const size = actualSize ? naturalSize : fitSize

  const copyDiagramImage = useCallback(async () => {
    if (copyState === 'copying') return
    setCopyState('copying')
    setCopyError('')
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('当前系统不支持复制图像')
      }
      const background = getComputedStyle(document.documentElement)
        .getPropertyValue('--surface-muted')
        .trim() || '#ffffff'
      const png = await renderSvgToPngBlob(viewerSvg, background)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      setCopyState('copied')
      window.setTimeout(() => setCopyState('idle'), 1800)
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : '未知错误')
      setCopyState('error')
      window.setTimeout(() => setCopyState('idle'), 2400)
    }
  }, [copyState, viewerSvg])

  useEffect(() => {
    closeButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        event.stopImmediatePropagation()
        void copyDiagramImage()
        return
      }
      if ((event.key === '+' || event.key === '=') && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        setScale((value) => clampScale(value + 0.25))
      }
      if (event.key === '-' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        setScale((value) => clampScale(value - 0.25))
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [copyDiagramImage, onClose])

  useEffect(() => {
    const handleResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const resetView = () => {
    setActualSize(false)
    setScale(1)
    setOffset({ x: 0, y: 0 })
  }

  const showActualSize = () => {
    setActualSize(true)
    setScale(1)
    setOffset({
      x: Math.max(0, (naturalSize.width - Math.max(240, viewport.width - 84)) / 2),
      y: Math.max(0, (naturalSize.height - Math.max(180, viewport.height - 170)) / 2),
    })
  }

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) return
    dragRef.current.active = false
    setDragging(false)
    event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return (
    <div
      className="mermaid-zoom-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Mermaid 大图查看器"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) onClose()
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <header className="mermaid-zoom-toolbar">
        <strong>{title}查看器</strong>
        <div className="mermaid-zoom-actions" aria-label="缩放操作">
          <button type="button" onClick={() => setScale((value) => clampScale(value - 0.25))} aria-label={`缩小${title}`}><Minus size={17} /></button>
          <output aria-label="当前缩放比例">{Math.round(scale * 100)}%</output>
          <button type="button" onClick={() => setScale((value) => clampScale(value + 0.25))} aria-label={`放大${title}`}><Plus size={17} /></button>
          <button type="button" onClick={resetView}><Maximize2 size={16} />适应窗口</button>
          <button type="button" onClick={showActualSize}>原始尺寸</button>
          <button
            type="button"
            className={copyState === 'copied' ? 'success' : ''}
            disabled={copyState === 'copying'}
            onClick={() => { void copyDiagramImage() }}
            aria-label={`复制${title}图像`}
          >
            {copyState === 'copied' ? <Check size={16} /> : <Copy size={16} />}
            {copyState === 'copying' ? '复制中...' : copyState === 'copied' ? '已复制' : '复制图像'}
          </button>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label={`关闭${title}查看器`}><X size={18} /></button>
        </div>
      </header>
      <div
        className={`mermaid-zoom-canvas${dragging ? ' dragging' : ''}`}
        onWheel={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setScale((value) => clampScale(value * Math.exp(-event.deltaY * 0.0015)))
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.stopPropagation()
          dragRef.current = {
            active: true,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: offset.x,
            originY: offset.y,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
          setDragging(true)
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current
          if (!drag.active || drag.pointerId !== event.pointerId) return
          setOffset({ x: drag.originX + event.clientX - drag.startX, y: drag.originY + event.clientY - drag.startY })
        }}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div
          className="mermaid-zoom-image"
          role="img"
          aria-label={`放大的 Mermaid ${title}`}
          style={{
            width: `${size.width}px`,
            height: `${size.height}px`,
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          }}
          dangerouslySetInnerHTML={{ __html: viewerSvg }}
        />
      </div>
      <p className={`mermaid-zoom-help${copyState === 'error' ? ' error' : ''}`}>
        {copyState === 'error' ? `复制失败：${copyError || '请检查 Windows 剪贴板权限后重试'}` : '滚轮缩放 · 拖动平移 · Ctrl+C 复制图像 · Esc 关闭'}
      </p>
    </div>
  )
}

async function renderSvgToPngBlob(svg: string, background: string) {
  const parser = new DOMParser()
  const svgDocument = parser.parseFromString(svg, 'image/svg+xml')
  const root = svgDocument.documentElement
  if (root.nodeName.toLowerCase() === 'parsererror') throw new Error('无法解析 Mermaid 图像')
  replaceForeignObjectLabels(svgDocument)

  const { width, height } = readSvgDimensions(svg)
  const maxDimensionScale = 4096 / Math.max(width, height)
  const maxPixelScale = Math.sqrt(12_000_000 / (width * height))
  const scale = Math.max(0.1, Math.min(2, maxDimensionScale, maxPixelScale))
  const outputWidth = Math.max(1, Math.round(width * scale))
  const outputHeight = Math.max(1, Math.round(height * scale))
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  root.setAttribute('width', String(outputWidth))
  root.setAttribute('height', String(outputHeight))

  const serialized = new XMLSerializer().serializeToString(root)
  const objectUrl = URL.createObjectURL(new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const image = await loadClipboardImage(objectUrl)
    const canvas = document.createElement('canvas')
    canvas.width = outputWidth
    canvas.height = outputHeight
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法创建图像画布')
    context.fillStyle = background
    context.fillRect(0, 0, outputWidth, outputHeight)
    context.drawImage(image, 0, 0, outputWidth, outputHeight)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('无法生成 PNG 图像'))
      }, 'image/png')
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

function replaceForeignObjectLabels(svgDocument: Document) {
  const svgNamespace = 'http://www.w3.org/2000/svg'
  svgDocument.querySelectorAll('foreignObject').forEach((foreignObject) => {
    const width = Number.parseFloat(foreignObject.getAttribute('width') ?? '0')
    const height = Number.parseFloat(foreignObject.getAttribute('height') ?? '0')
    const x = Number.parseFloat(foreignObject.getAttribute('x') ?? '0')
    const y = Number.parseFloat(foreignObject.getAttribute('y') ?? '0')
    const paragraphs = Array.from(foreignObject.querySelectorAll('p'))
      .map((paragraph) => paragraph.textContent?.trim() ?? '')
      .filter(Boolean)
    const lines = paragraphs.length > 0
      ? paragraphs
      : [foreignObject.textContent?.trim() ?? ''].filter(Boolean)
    const text = svgDocument.createElementNS(svgNamespace, 'text')
    text.setAttribute('x', String(x + width / 2))
    text.setAttribute('y', String(y + height / 2))
    text.setAttribute('text-anchor', 'middle')
    text.setAttribute('dominant-baseline', 'middle')
    text.setAttribute('font-family', '"Microsoft YaHei", "Segoe UI", sans-serif')
    text.setAttribute('font-size', '16')
    lines.forEach((line, index) => {
      const tspan = svgDocument.createElementNS(svgNamespace, 'tspan')
      tspan.setAttribute('x', String(x + width / 2))
      tspan.setAttribute('dy', index === 0 ? `${-(lines.length - 1) * 0.6}em` : '1.2em')
      tspan.textContent = line
      text.appendChild(tspan)
    })
    foreignObject.replaceWith(text)
  })
}

function loadClipboardImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法加载 Mermaid 图像'))
    image.src = source
  })
}

function clampScale(value: number) {
  return Math.min(5, Math.max(0.5, value))
}

function fitSvgIntoViewport(aspectRatio: number, viewportWidth: number, viewportHeight: number) {
  const maxWidth = Math.max(240, viewportWidth - 84)
  const maxHeight = Math.max(180, viewportHeight - 170)
  let width = maxWidth
  let height = width / aspectRatio
  if (height > maxHeight) {
    height = maxHeight
    width = height * aspectRatio
  }
  return { width: Math.round(width), height: Math.round(height) }
}

function namespaceSvg(svg: string, prefix: string) {
  const ids = Array.from(svg.matchAll(/\bid="([^"]+)"/g), (match) => match[1])
  let namespaced = svg
  for (const id of ids.sort((left, right) => right.length - left.length)) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    namespaced = namespaced.replace(new RegExp(`#${escaped}(?=[)"'\\s;,}])`, 'g'), `#${prefix}${id}`)
    namespaced = namespaced.replace(new RegExp(`id="${escaped}"`, 'g'), `id="${prefix}${id}"`)
  }
  return namespaced
}
