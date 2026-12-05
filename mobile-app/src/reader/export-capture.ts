import type { DocumentType } from '../document-types'
import type { HeadingItem } from '../html-processing'
import type { DiagramStyle, PrintFontSize, PrintStyle, ReaderTheme, ThemeMode } from '../reader-settings'

export function findActiveHeading(
  fileType: DocumentType,
  headings: HeadingItem[],
  iframe: HTMLIFrameElement | null,
) {
  let active = ''
  const frameTop = fileType === 'html' ? iframe?.getBoundingClientRect().top ?? 0 : 0
  for (const heading of headings) {
    let element: HTMLElement | null | undefined
    try {
      element = fileType === 'html'
        ? iframe?.contentDocument?.getElementById(heading.id)
        : window.document.getElementById(heading.id)
    } catch {
      return active
    }
    if (!element) continue
    const top = element.getBoundingClientRect().top + frameTop
    if (top <= 132) active = heading.id
    else if (!active) return heading.id
    else break
  }
  return active
}

export const MAX_EXPORT_CANVAS_EDGE = 32767
export const MAX_EXPORT_CANVAS_PIXELS = 12_000_000
export const EXPORT_RESOURCE_WAIT_TIMEOUT_MS = 3000

export function calculateExportScale(width: number, height: number) {
  const edgeScale = MAX_EXPORT_CANVAS_EDGE / Math.max(1, width, height)
  const pixelScale = Math.sqrt(MAX_EXPORT_CANVAS_PIXELS / Math.max(1, width * height))
  return Math.max(0.01, Math.min(2, edgeScale, pixelScale))
}

export function canvasToPngBytes(canvas: HTMLCanvasElement) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('无法生成 PNG 图片'))
        return
      }
      void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
    }, 'image/png')
  })
}

export function cropCanvas(source: HTMLCanvasElement, top: number, height: number) {
  const output = document.createElement('canvas')
  output.width = source.width
  output.height = Math.max(1, Math.min(height, source.height - top))
  output.getContext('2d')?.drawImage(
    source,
    0,
    top,
    source.width,
    output.height,
    0,
    0,
    output.width,
    output.height,
  )
  return output
}

export function paginateCanvas(source: HTMLCanvasElement) {
  const pageHeight = Math.max(1, Math.round(source.width * 1.414))
  const pages: HTMLCanvasElement[] = []
  for (let top = 0; top < source.height; top += pageHeight) {
    pages.push(cropCanvas(source, top, Math.min(pageHeight, source.height - top)))
  }
  return pages
}

export async function captureHtmlFrameAsCanvas(iframe: HTMLIFrameElement | null, themeMode: ThemeMode) {
  const frameDocument = iframe?.contentDocument
  const frameWindow = iframe?.contentWindow
  const targetElement = frameDocument?.body
  if (!iframe || !frameDocument || !frameWindow || !targetElement) {
    throw new Error('无法获取 HTML 绘制区域')
  }

  await waitForFrameResources(frameDocument)

  const originalHeight = iframe.style.height
  const originalOverflow = iframe.style.overflow

  try {
    let { width, height } = measureFrameDocument(frameDocument, iframe)
    iframe.style.height = `${height}px`
    iframe.style.overflow = 'hidden'

    await nextAnimationFrame(frameWindow)
    await nextAnimationFrame(frameWindow)

    ;({ width, height } = measureFrameDocument(frameDocument, iframe))
    const backgroundColor = resolveFrameBackground(frameDocument, themeMode)
    const scale = calculateExportScale(width, height)

    const { default: html2canvas } = await import('html2canvas-pro')
    return html2canvas(targetElement, {
      useCORS: true,
      scale,
      backgroundColor,
      windowWidth: width,
      windowHeight: height,
      width,
      height,
      scrollX: 0,
      scrollY: 0,
    })
  } finally {
    iframe.style.height = originalHeight
    iframe.style.overflow = originalOverflow
  }
}

export async function captureHtmlSourceAsCanvas(srcDoc: string, themeMode: ThemeMode) {
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;'
  iframe.setAttribute('sandbox', 'allow-same-origin')
  iframe.srcdoc = srcDoc
  document.body.appendChild(iframe)
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('HTML 导出准备超时')), 5000)
      iframe.addEventListener('load', () => {
        window.clearTimeout(timeout)
        resolve()
      }, { once: true })
    })
    return await captureHtmlFrameAsCanvas(iframe, themeMode)
  } finally {
    iframe.remove()
  }
}

export async function waitForFrameResources(frameDocument: Document) {
  const images = Array.from(frameDocument.images).filter((image) => !image.complete)
  await Promise.race([
    Promise.all([
      frameDocument.fonts?.ready.catch(() => undefined),
      ...images.map(
        (image) =>
          new Promise<void>((resolve) => {
            image.addEventListener('load', () => resolve(), { once: true })
            image.addEventListener('error', () => resolve(), { once: true })
          }),
      ),
    ]),
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, EXPORT_RESOURCE_WAIT_TIMEOUT_MS)
    }),
  ])
}

export function measureFrameDocument(frameDocument: Document, iframe: HTMLIFrameElement) {
  const body = frameDocument.body
  const root = frameDocument.documentElement
  const width = Math.ceil(Math.max(
    iframe.clientWidth,
    root.clientWidth,
    root.scrollWidth,
    body.clientWidth,
    body.scrollWidth,
    body.offsetWidth,
  ))
  const height = Math.ceil(Math.max(
    iframe.clientHeight,
    root.clientHeight,
    root.scrollHeight,
    body.clientHeight,
    body.scrollHeight,
    body.offsetHeight,
  ))

  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
  }
}

export function resolveFrameBackground(frameDocument: Document, themeMode: ThemeMode) {
  const fallback = themeMode === 'dark' ? '#171e1a' : '#fffdf8'
  const frameWindow = frameDocument.defaultView
  if (!frameWindow) return fallback

  const bodyColor = frameWindow.getComputedStyle(frameDocument.body).backgroundColor
  if (bodyColor && bodyColor !== 'rgba(0, 0, 0, 0)' && bodyColor !== 'transparent') return bodyColor

  const rootColor = frameWindow.getComputedStyle(frameDocument.documentElement).backgroundColor
  if (rootColor && rootColor !== 'rgba(0, 0, 0, 0)' && rootColor !== 'transparent') return rootColor

  return fallback
}

export function nextAnimationFrame(frameWindow: Window) {
  return new Promise<void>((resolve) => {
    frameWindow.requestAnimationFrame(() => resolve())
  })
}

export const PRINT_CSS = `<style>@media print{body{margin:0;padding:12mm}table{page-break-inside:avoid}pre{white-space:pre-wrap;word-break:break-all}img{max-width:100%;page-break-inside:avoid}h1,h2,h3,h4,h5,h6{page-break-after:avoid}.reader-header,.reader-toolbar,.search-panel,.reader-status,.sheet-backdrop,[data-reader-control]{display:none!important}.windows-markdown-table table{display:table!important}.windows-markdown-table thead{display:table-header-group!important;position:static!important;clip-path:none!important}.windows-markdown-table tbody{display:table-row-group!important}.windows-markdown-table tr{display:table-row!important}.windows-markdown-table td,.windows-markdown-table th{display:table-cell!important}.windows-markdown-table td::before{display:none!important}}</style>`

const READER_PRINT_CSS = `
  @page { margin: 12mm; background-color: var(--reader-surface); }
  :root, body { min-width: 0; min-height: 0; background: var(--reader-surface); color: var(--text); }
  :root { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  :root[data-print-style='plain'] {
    color-scheme: light;
    --reader-surface: #fff;
    --surface-muted: #f5f6f5;
    --text: #202622;
    --text-strong: #111813;
    --text-muted: #48544d;
    --border: #d5dbd6;
    --accent: #17634e;
    --accent-soft: #eef4f0;
    --code-bg: #f5f6f5;
    --code-text: #242924;
    --syntax-comment: #53635a;
    --syntax-keyword: #66368a;
    --syntax-string: #266147;
    --syntax-title: #245785;
  }
  [data-print-style='plain'] :is(.hljs-number, .hljs-literal, .hljs-tag, .hljs-name, .hljs-deletion, .hljs-symbol, .hljs-bullet) { color: #8e3d31; }
  [data-print-style='plain'] :is(.hljs-type, .hljs-built_in, .hljs-attribute, .hljs-params) { color: #705005; }
  [data-print-style='plain'] :is(.hljs-variable, .hljs-template-variable, .hljs-regexp, .hljs-link) { color: #145e71; }
  [data-print-style='plain'] .hljs-addition { color: #266147; }
  body { margin: 0; padding: 0; }
  .print-reader, .print-reader .reader-content { width: 100%; max-width: none; height: auto; overflow: visible; margin: 0; padding: 0; }
  .print-reader .source-view { background: var(--reader-surface); color: var(--text); }
  .print-reader :is(pre, pre code) { white-space: pre-wrap; overflow-wrap: anywhere; word-break: normal; overflow: visible; }
  .print-reader :is(h1,h2,h3,h4,h5,h6) { break-after: avoid; }
  .print-reader :is(.markdown-table-block, .markdown-table-wrap, .table-cell-value, .mermaid-svg) { overflow: visible; }
  .print-reader .markdown-table-wrap { border: 0; border-radius: 0; box-shadow: none; }
  .print-reader .markdown-table-wrap::after, .print-reader .windows-markdown-table td::before { display: none; }
  .print-reader .markdown-table-wrap table {
    display: table;
    /* Keep the outside stroke inside the printable area at fractional scales. */
    width: calc(100% - 2px);
    min-width: 0;
    table-layout: fixed;
    border-collapse: separate;
    border-spacing: 0;
  }
  .print-reader .markdown-table-wrap thead { display: table-header-group; position: static; width: auto; height: auto; clip-path: none; overflow: visible; }
  .print-reader .markdown-table-wrap tbody { display: table-row-group; }
  .print-reader .markdown-table-wrap colgroup { display: table-column-group; }
  .print-reader .markdown-table-wrap tr { display: table-row; break-inside: avoid; }
  [data-print-style] .print-reader .markdown-table-wrap :is(th,td) {
    display: table-cell;
    white-space: normal;
    overflow-wrap: anywhere;
    border: 0;
    border-left: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }
  .print-reader .markdown-table-wrap thead tr:first-child th { border-top: 1px solid var(--border); }
  [data-print-style] .print-reader .markdown-table-wrap :is(th,td):last-child { border-right: 1px solid var(--border); }
  .print-reader .markdown-table-wrap th { background: var(--reader-table-header, var(--surface-muted)); }
  .print-reader .mermaid-diagram { break-inside: avoid; margin-inline: 0; }
  .print-reader :is(img, .mermaid-svg svg) { display: block; max-width: 100%; max-height: 240mm; height: auto; object-fit: contain; break-inside: avoid; }
  .print-reader :is(.katex-display, .katex-display > .katex) { max-width: 100%; white-space: normal; }
`

export function readPrintStyles(source: Document) {
  return Array.from(source.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style'))
    .map((node) => {
      if (node instanceof HTMLStyleElement) return node.outerHTML
      return `<link rel="stylesheet" href="${escapeHtml(node.href)}">`
    }).join('')
}

export function buildPrintDocument(
  title: string,
  bodyHtml: string,
  appearance: { theme: ReaderTheme; layoutClasses: string; styles: string; printStyle: PrintStyle; fontSize: PrintFontSize },
) {
  return `<!doctype html>
<html lang="zh-CN" data-theme="${appearance.theme}" data-print-style="${appearance.printStyle}">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  ${appearance.styles}
  <style>${READER_PRINT_CSS}${appearance.fontSize === 'reader' ? '' : `.print-reader :is(.reader-content, .source-view) { font-size: ${appearance.fontSize}pt; }`}</style>
</head>
<body class="print-reader ${escapeHtml(appearance.layoutClasses)}">
  ${bodyHtml}
</body>
</html>`
}

export function markdownPdfTitle(fileName: string) {
  const leafName = fileName.split(/[\\/]/).at(-1) ?? fileName
  return leafName.replace(/\.(?:md|markdown|mdown)$/i, '').trim() || 'Markdown'
}

export async function recolorPrintDiagrams(snapshot: HTMLElement, style: DiagramStyle, signal: AbortSignal) {
  const figures = snapshot.querySelectorAll<HTMLElement>('[data-mermaid-source][data-render-status="ready"]')
  if (!figures.length) return
  const { renderMermaidSvg } = await import('../mermaid-renderer')
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-10000px;top:0'
  document.body.appendChild(host)
  try {
    for (const figure of figures) {
      signal.throwIfAborted()
      const source = figure.dataset.mermaidSource
      const target = figure.querySelector('.mermaid-svg')
      if (!source || !target) continue
      try {
        const diagram = await renderMermaidSvg(source, 'light', style, 'print-' + crypto.randomUUID(), host, () => signal.aborted)
        target.innerHTML = diagram.svg
      } catch {
        const fallback = snapshot.ownerDocument.createElement('pre')
        fallback.textContent = source
        figure.replaceWith(fallback)
      } finally {
        host.replaceChildren()
      }
    }
  } finally {
    host.remove()
  }
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export function highlightMatches(container: HTMLElement, query: string) {
  clearHighlights(container)
  const needle = query.trim()
  if (!needle) return []

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      return parent?.closest('style, script, [data-search-exclude="true"], [data-reader-control], .katex')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT
    },
  })
  const textNodes: Text[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node instanceof Text && node.nodeValue?.toLowerCase().includes(needle.toLowerCase())) {
      textNodes.push(node)
    }
  }

  for (const textNode of textNodes) {
    const text = textNode.nodeValue ?? ''
    const lowerText = text.toLowerCase()
    const lowerNeedle = needle.toLowerCase()
    const fragment = document.createDocumentFragment()
    let lastIndex = 0
    let index = lowerText.indexOf(lowerNeedle)

    while (index >= 0) {
      fragment.append(document.createTextNode(text.slice(lastIndex, index)))
      const mark = document.createElement('mark')
      mark.className = 'search-hit'
      mark.textContent = text.slice(index, index + needle.length)
      fragment.append(mark)
      lastIndex = index + needle.length
      index = lowerText.indexOf(lowerNeedle, lastIndex)
    }

    fragment.append(document.createTextNode(text.slice(lastIndex)))
    textNode.parentNode?.replaceChild(fragment, textNode)
  }

  return Array.from(container.querySelectorAll<HTMLElement>('mark.search-hit'))
}

export function clearHighlights(container: HTMLElement) {
  container.querySelectorAll('mark.search-hit').forEach((mark) => {
    mark.replaceWith(document.createTextNode(mark.textContent ?? ''))
  })
  container.normalize()
}
