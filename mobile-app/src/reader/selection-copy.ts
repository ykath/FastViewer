import { buildRichTextPayload, writePlainTextToClipboard, writeRichTextToClipboard } from '../rich-text-copy'

export type SelectionCopyFormat = 'rich' | 'markdown' | 'html'

export function cloneReaderSelection(root: HTMLElement, range: Range) {
  const snapshot = root.ownerDocument.createElement('article')
  let fragment: Node = range.cloneContents()
  let parent = range.commonAncestorContainer
  if (parent.nodeType !== Node.ELEMENT_NODE) parent = parent.parentNode!
  while (parent !== root) {
    const wrapper = parent.cloneNode(false)
    wrapper.appendChild(fragment)
    fragment = wrapper
    parent = parent.parentNode!
  }
  snapshot.appendChild(fragment)

  // A Range can start inside a cell, so compare the cloned tables with the
  // intersected source tables before treating a fragment as a Markdown table.
  const tables = Array.from(root.querySelectorAll('table')).filter((table) => range.intersectsNode(table))
  snapshot.querySelectorAll('table').forEach((table, index) => {
    const source = tables[index]
    const rows = Array.from(table.rows)
    const complete = source && rows.length === source.rows.length && rows.every((row, rowIndex) => {
      const cells = source.rows[rowIndex].cells
      return row.cells.length === cells.length && Array.from(row.cells).every((cell, column) =>
        cell.textContent === cells[column].textContent && cell.innerHTML === cells[column].innerHTML)
    })
    if (!complete) table.dataset.partialSelection = 'true'
  })
  return snapshot
}

export async function copyReaderSelection(snapshot: HTMLElement, format: SelectionCopyFormat) {
  if (format === 'markdown') {
    const { selectionToMarkdown } = await import('./selection-markdown')
    if (await writePlainTextToClipboard(selectionToMarkdown(snapshot))) return
  } else {
    const payload = await buildRichTextPayload(snapshot, '', { fragment: format === 'html' })
    if (format === 'rich') return writeRichTextToClipboard(payload)
    if (await writePlainTextToClipboard(payload.html)) return
  }
  throw new Error('系统剪贴板写入失败')
}
