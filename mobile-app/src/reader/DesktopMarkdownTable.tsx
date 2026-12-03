import { Children, cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Copy } from 'lucide-react'
import type { Element } from 'hast'
import { toText } from 'hast-util-to-text'
import { buildRichTextPayload, writePlainTextToClipboard, writeRichTextToClipboard } from '../rich-text-copy'

type TableElement = ReactElement<{ children?: ReactNode; 'data-column'?: string; scope?: string; role?: string }>

function tableElement(child: ReactNode): child is TableElement {
  return isValidElement(child) && typeof child.type === 'string'
}

function tableRows(node: Element | undefined) {
  return node?.children.flatMap((section) => section.type === 'element'
    ? section.children.filter((row): row is Element => row.type === 'element' && row.tagName === 'tr')
    : []) ?? []
}

function clipboardText(html: string) {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const table = parsed.querySelector('table')
  if (!table) return ''
  return Array.from(table.rows, (row) => Array.from(row.cells, (cell) => {
    cell.querySelectorAll('br').forEach((element) => element.replaceWith('\n'))
    cell.querySelectorAll('img').forEach((image) => image.replaceWith(image.alt))
    const text = (cell.textContent ?? '').trim()
    return /[\t\r\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }).join('\t')).join('\r\n')
}

export function DesktopMarkdownTable({ children, node }: { children: ReactNode; node?: Element }) {
  const group = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const dialogBody = useRef<HTMLDivElement>(null)
  const [stacked, setStacked] = useState(false)
  const [hasWideContent, setHasWideContent] = useState(false)
  const [status, setStatus] = useState('')
  const { labels, columnWidths } = useMemo(() => {
    const rows = tableRows(node)
    const labels = (rows[0]?.children ?? []).flatMap((cell) => cell.type === 'element' ? [toText(cell)] : [])
    const widths = labels.map((label, index) => {
      const lengths = rows.slice(1, 17).map((row) => {
        const cell = row.children.filter((item) => item.type === 'element')[index]
        return cell ? toText(cell).length : 0
      })
      return Math.max(12, Math.min(28, Math.max(label.length, ...lengths)))
    })
    const total = widths.reduce((sum, value) => sum + value, 0)
    return { labels, columnWidths: widths.map((value) => `${100 * value / total}%`) }
  }, [node])

  useEffect(() => {
    const element = group.current
    if (!element) return
    const adjust = () => {
      const fontSize = Number.parseFloat(getComputedStyle(element).fontSize)
      setStacked(element.clientWidth < labels.length * fontSize * 6)
    }
    const observer = new ResizeObserver(adjust)
    observer.observe(element)
    adjust()
    return () => observer.disconnect()
  }, [labels.length])

  useEffect(() => {
    const element = table.current
    if (!element) return
    const check = () => setHasWideContent(wideCells(element).length > 0)
    const observer = new ResizeObserver(check)
    observer.observe(element)
    check()
    return () => observer.disconnect()
  }, [node, stacked])

  const openWideContent = () => {
    if (!table.current || !dialog.current || !dialogBody.current) return
    const cells = wideCells(table.current)
    if (!cells.length) return
    dialogBody.current.replaceChildren(...cells.map((cell) => cell.cloneNode(true)))
    dialog.current.showModal()
  }

  const copy = async () => {
    if (!table.current) return
    try {
      const payload = await buildRichTextPayload(table.current, 'Markdown 表格')
      const text = clipboardText(payload.html)
      try {
        await writeRichTextToClipboard({ ...payload, text })
        setStatus('已复制表格')
        return
      } catch {
        if (await writePlainTextToClipboard(text)) {
          setStatus('已复制表格文本')
          return
        }
      }
    } catch {
      // The user can still select and copy individual cells.
    }
    setStatus('复制失败，请重试')
  }

  const contents = Children.map(children, (section) => {
    if (!tableElement(section)) return section
    return cloneElement(section, { role: 'rowgroup' }, Children.map(section.props.children, (row) => {
      if (!tableElement(row)) return row
      let column = 0
      return cloneElement(row, { role: 'row' }, Children.map(row.props.children, (cell) => {
        if (!tableElement(cell)) return cell
        const label = labels[column++]
        return cell.type === 'th' ? cloneElement(cell, { role: 'columnheader', scope: 'col' }) : cloneElement(cell, { role: 'cell', 'data-column': label || `第 ${column} 列` },
          <span className="table-cell-value">{cell.props.children}</span>)
      }))
    }))
  })

  return <div ref={group} className={`markdown-table-block windows-markdown-table${stacked ? ' stacked' : ''}`}>
    <div className="table-copy-tools" data-reader-control data-html2canvas-ignore="true">
      <span role="status">{status}</span>
      {hasWideContent && <button type="button" onClick={openWideContent}>查看超宽内容</button>}
      <button type="button" onClick={() => { void copy() }}><Copy size={15} />复制表格</button>
    </div>
    <div className="markdown-table-wrap"><table ref={table} role="table">
      {columnWidths.length > 0 && <colgroup>{columnWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>}
      {contents}
    </table></div>
    {hasWideContent && <dialog className="table-wide-dialog" ref={dialog} aria-label="表格超宽内容" data-reader-control data-html2canvas-ignore="true">
      <form method="dialog"><button type="submit" className="secondary-action">关闭</button></form>
      <div className="table-wide-content" ref={dialogBody} />
    </dialog>}
  </div>
}

function wideCells(table: HTMLTableElement) {
  return Array.from(table.querySelectorAll<HTMLElement>('.table-cell-value')).filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
}
