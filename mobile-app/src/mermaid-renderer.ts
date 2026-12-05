import type { LayoutLoaderDefinition, MermaidConfig } from 'mermaid'
import { readerThemeMode, type DiagramStyle, type ReaderTheme } from './reader-settings'

const refinedLayout = 'lightpage-flowchart'
const rectangleShapes = new Set(['rect', 'squareRect', 'proc', 'process', 'rectangle', 'rounded', 'roundedRect'])
const decisionShapes = new Set(['diamond', 'diam', 'decision', 'question'])
const fontFamily = 'system-ui, "Microsoft YaHei", sans-serif'
let registerLayouts: Promise<void> | undefined

type Mermaid = typeof import('mermaid').default
export type DiagramKind = 'flowchart' | 'sequence' | 'state' | 'other'

function loadLayouts(mermaid: Mermaid) {
  registerLayouts ??= import('@mermaid-js/layout-elk').then(({ default: layouts }) => {
    const elk = layouts.find((entry) => entry.name === 'elk')
    if (!elk) throw new Error('ELK layout is unavailable')
    const refined: LayoutLoaderDefinition = {
      name: refinedLayout,
      algorithm: elk.algorithm,
      async loader() {
        const engine = await elk.loader() as typeof import('@mermaid-js/layout-elk/dist/render.d.ts')
        const { createCommonLayoutRenderer, defaultMeasureLayout } = await import('mermaid')
        const render = createCommonLayoutRenderer({
          prepareLayout(data, context) {
            for (const node of data.nodes) {
              if (node.isGroup || !node.shape) continue
              const decision = decisionShapes.has(node.shape)
              if (!decision && !rectangleShapes.has(node.shape)) continue
              node.shape = 'rect'
              node.rx = node.ry = 16
              node.height = Math.max(node.height ?? 0, 60)
              node.labelPaddingX = 32
              node.padding = 14
              if (decision) node.cssClasses = (node.cssClasses ?? '') + ' lp-decision'
            }
            return engine.prepareLayoutForElk(data, context)
          },
          async measureLayout(data, context) {
            const measured = await defaultMeasureLayout(data, context)
            const edges = new Map(data.edges.map((edge) => [edge.id, edge]))
            measured.groups.edgeLabels.selectAll<SVGGElement, unknown>('g.label[data-id]').each(function () {
              const edge = edges.get(this.getAttribute('data-id') ?? '')
              const label = this.querySelector('text')
              const background = this.querySelector('rect.background')
              if (!edge?.label || !label || !background) return
              const bounds = label.getBBox()
              const width = bounds.width + 24
              const height = Math.max(26, bounds.height + 8)
              background.setAttribute('x', String(bounds.x - 12))
              background.setAttribute('y', String(bounds.y - (height - bounds.height) / 2))
              background.setAttribute('width', String(width))
              background.setAttribute('height', String(height))
              edge.width = width
              edge.height = height
            })
            return measured
          },
          runLayoutCore: engine.runElkLayoutCore,
          paintOptions: { skipIntersect: true },
        })
        return { render }
      },
    }
    mermaid.registerLayoutLoaders([...layouts, refined])
  }).catch((error: unknown) => {
    registerLayouts = undefined
    throw error
  })
  return registerLayouts
}

const palette = {
  light: { node: '#e3f1fc', border: '#cad9e7', text: '#07548f', decision: '#f1f8fe', line: '#737e89', edge: '#f3f8fd', cluster: '#f5f9fd' },
  dark: { node: '#20384e', border: '#486780', text: '#b8e0ff', decision: '#192e41', line: '#9aaebf', edge: '#233b51', cluster: '#182735' },
  warm: { node: '#f2e1c9', border: '#baa381', text: '#533622', decision: '#fff8e8', line: '#84522d', edge: '#fff8e8', cluster: '#faf3e6' },
  contrast: { node: '#1e1e1e', border: '#ffdf57', text: '#ffffff', decision: '#302601', line: '#ffdf57', edge: '#141414', cluster: '#080808' },
  'pine-ink': { node: '#e3eee5', border: '#89a899', text: '#264e3c', decision: '#f2ecdc', line: '#396953', edge: '#faf7ef', cluster: '#f0eee3' },
  'rose-pine-dawn': { node: '#f0e8f5', border: '#a58cad', text: '#514065', decision: '#f7e8de', line: '#765e93', edge: '#fffaf3', cluster: '#faf4ed' },
  'tokyo-night-storm': { node: '#333e61', border: '#7aa2f7', text: '#e3e9ff', decision: '#302e50', line: '#a9b9e5', edge: '#292e42', cluster: '#24283b' },
} satisfies Record<ReaderTheme, { node: string; border: string; text: string; decision: string; line: string; edge: string; cluster: string }>

function diagramTheme(theme: ReaderTheme): MermaidConfig {
  const colors = palette[theme]
  return {
    theme: 'base',
    darkMode: readerThemeMode(theme) === 'dark',
    fontFamily,
    fontSize: 14,
    themeVariables: {
      fontFamily, fontSize: '14px', primaryColor: colors.node,
      primaryBorderColor: colors.border, primaryTextColor: colors.text,
      lineColor: colors.line, edgeLabelBackground: colors.edge,
      clusterBkg: colors.cluster, clusterBorder: colors.border, titleColor: colors.text,
    },
  }
}

function refinedConfig(theme: ReaderTheme, kind: DiagramKind): MermaidConfig {
  const colors = palette[theme]
  const dark = readerThemeMode(theme) === 'dark'
  const base = diagramTheme(theme)
  if (kind === 'sequence') {
    return {
      ...base,
      themeVariables: {
        ...base.themeVariables,
        actorBkg: colors.node, actorBorder: colors.border, actorTextColor: colors.text,
        actorLineColor: colors.line, signalColor: colors.line, signalTextColor: colors.text,
        noteBkgColor: dark ? '#3d331f' : '#fff4d5', noteBorderColor: dark ? '#9c8155' : '#c8a86b',
        noteTextColor: dark ? '#ffe5ae' : '#573b16', labelBoxBkgColor: colors.cluster,
        labelBoxBorderColor: colors.border, labelTextColor: colors.text, loopTextColor: colors.text,
        activationBkgColor: colors.edge, activationBorderColor: colors.line,
      },
      themeCSS: 'rect.actor, rect.labelBox, rect.note { rx: 6px; ry: 6px; } .actor-line { opacity: 0.7; }',
      sequence: {
        useMaxWidth: false, width: 126, height: 50, actorMargin: 32,
        messageMargin: 25, noteMargin: 9, diagramMarginX: 12, diagramMarginY: 14,
        actorFontFamily: fontFamily, noteFontFamily: fontFamily, messageFontFamily: fontFamily,
        actorFontSize: 15, actorFontWeight: 600, noteFontSize: 14, messageFontSize: 15,
        wrap: true, wrapPadding: 10,
      },
    }
  }
  if (kind === 'state') {
    return {
      ...base,
      themeVariables: {
        ...base.themeVariables,
        stateBkg: colors.node, stateLabelColor: colors.text, transitionColor: colors.line,
        transitionLabelColor: colors.text, labelBackgroundColor: colors.edge,
        compositeBackground: colors.cluster, compositeTitleBackground: colors.node,
        compositeBorder: colors.border, specialStateColor: colors.text,
      },
      state: { useMaxWidth: false, nodeSpacing: 44, rankSpacing: 44, padding: 12, radius: 8 },
    }
  }
  return {
    ...base,
    layout: refinedLayout,
    themeCSS: [
      '.node text, .edgeLabel text { font-weight: 600; }',
      '.node text { font-size: 14px; }',
      '.node tspan[font-weight="normal"], .edgeLabel tspan[font-weight="normal"] { font-weight: 600; }',
      '.node rect.label-container { rx: 16px; ry: 16px; }',
      '.edgeLabel text { font-size: 13px; }',
      '.edgeLabel rect.background { opacity: 1; rx: 12px; ry: 12px; fill: ' + colors.edge + '; stroke: ' + colors.border + ' !important; stroke-width: 1px; }',
      '.lp-decision .label-container { fill: ' + colors.decision + '; stroke-dasharray: 2 2; }',
      '.edgeLabel text { fill: ' + colors.text + '; }',
      '.edgePaths .flowchart-link { stroke-width: 1.25px; stroke-linejoin: round; stroke-linecap: round; }',
    ].join('\n'),
    flowchart: { useMaxWidth: false, nodeSpacing: 40, rankSpacing: 40, diagramPadding: 8, curve: 'rounded' },
  }
}

const secureKeys = ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'htmlLabels']

function sourceOptions(source: string) {
  const frontmatter = /^\s*---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source)
  const body = source.slice(frontmatter?.[0].length ?? 0)
  const header = body.replace(/%%\{[\s\S]*?\}%%/g, '').split(/\r?\n/)
    .map((line) => line.trim()).find((line) => line && !line.startsWith('%%')) ?? ''
  let kind: DiagramKind = 'other'
  if (/^(?:flowchart|graph)\b/i.test(header)) kind = 'flowchart'
  else if (/^sequenceDiagram\b/i.test(header)) kind = 'sequence'
  else if (/^stateDiagram(?:-v2)?\b/i.test(header)) kind = 'state'
  const hasConfig = /(?:^|\n)\s*config\s*:/i.test(frontmatter?.[1] ?? '') || /%%\{\s*(?:init|initialize)\s*:/i.test(body)
  // Recognize author directives, leaving the parsing and shape handling to Mermaid.
  const hasStyles = /(?:^|[;\n])\s*(?:classDef|class|style|linkStyle)\s+/i.test(body) || /:::[\w-]+/.test(body)
  const explicitElk = /(?:^|[{\s,])["']?layout["']?\s*:\s*["']?elk(?:[.\w-]*)\b/i.test(source)
    || /(?:^|[{\s,])["']?defaultRenderer["']?\s*:\s*["']?elk\b/i.test(source)
  return { kind, hasConfig, hasStyles, explicitElk }
}

// Mermaid's initialize/render configuration is shared within this window.
let renderQueue: Promise<void> = Promise.resolve()

export function renderMermaidSvg(
  source: string, themeMode: ReaderTheme, diagramStyle: DiagramStyle, id: string, host: HTMLElement,
  isCancelled?: () => boolean,
) {
  const result = renderQueue.then(() => {
    if (!host.isConnected || isCancelled?.()) throw new DOMException('图表渲染已取消', 'AbortError')
    return renderDiagram(source, themeMode, diagramStyle, id, host)
  })
  renderQueue = result.then(() => undefined, () => undefined)
  return result
}

async function renderDiagram(
  source: string, themeMode: ReaderTheme, diagramStyle: DiagramStyle, id: string, host: HTMLElement,
) {
  const { default: mermaid } = await import('mermaid')
  const { kind, hasConfig, hasStyles, explicitElk } = sourceOptions(source)
  const useRefined = diagramStyle === 'refined' && kind !== 'other' && !hasConfig && !hasStyles
  const render = async (refined: boolean) => {
    const appearance: MermaidConfig = refined
      ? refinedConfig(themeMode, kind)
      : { ...(themeMode === 'light' || themeMode === 'dark'
        ? { theme: themeMode === 'dark' ? 'dark' : 'neutral' }
        : diagramTheme(themeMode)), flowchart: { useMaxWidth: false } }
    mermaid.initialize({
      ...appearance,
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      htmlLabels: false,
      secure: secureKeys,
    })
    const { svg } = await mermaid.render(id, source, host)
    return svg
  }

  await document.fonts?.ready
  if (useRefined) {
    try {
      if (kind === 'flowchart') await loadLayouts(mermaid)
      return { svg: await render(true), kind, appearance: 'refined' as const }
    } catch {
      host.replaceChildren()
      return { svg: await render(false), kind, appearance: 'fallback' as const }
    }
  }
  if (explicitElk) await loadLayouts(mermaid).catch(() => undefined)
  return { svg: await render(false), kind, appearance: 'original' as const }
}
