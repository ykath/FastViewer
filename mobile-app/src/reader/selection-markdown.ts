import TurndownService from 'turndown'
import { cleanReaderCopyContent } from '../rich-text-copy'

export function selectionToMarkdown(snapshot: HTMLElement) {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' })
  turndown.addRule('strikethrough', {
    filter: ['del', 's'],
    replacement: (content) => '~~' + content + '~~',
  })
  turndown.addRule('taskCheckbox', {
    filter: (node) => node.nodeName === 'INPUT' && node.getAttribute('type') === 'checkbox',
    replacement: (_content, node) => node.hasAttribute('checked') ? '[x] ' : '[ ] ',
  })
  turndown.addRule('mermaidSource', {
    filter: (node) => node.hasAttribute('data-mermaid-source'),
    replacement: (_content, node) => {
      const pre = snapshot.ownerDocument.createElement('pre')
      const code = pre.appendChild(snapshot.ownerDocument.createElement('code'))
      code.className = 'language-mermaid'
      code.textContent = node.getAttribute('data-mermaid-source')
      return '\n\n' + turndown.turndown(pre.outerHTML) + '\n\n'
    },
  })
  turndown.addRule('math', {
    filter: (node) => node.classList.contains('katex') || node.classList.contains('katex-display'),
    replacement: (content, node) => {
      const source = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      if (!source) return content
      return node.classList.contains('katex-display') ? '\n\n$$\n' + source + '\n$$\n\n' : '$' + source + '$'
    },
  })
  turndown.addRule('tableSelection', {
    filter: 'table',
    replacement: (_content, node) => {
      const table = node as HTMLTableElement
      const rows = Array.from(table.rows)
      if (table.dataset.partialSelection || !table.tHead || rows.length < 1) {
        return '\n\n' + rows.map((row) => Array.from(row.cells)
          .map((cell) => turndown.escape(cell.textContent?.trim() ?? '')).join(' · ')).join('  \n') + '\n\n'
      }
      const formatted = rows.map((row) => '| ' + Array.from(row.cells)
        .map((cell) => turndown.turndown(cell.innerHTML).replace(/(?<!\\)\|/g, '\\|').replace(/\n+/g, '<br>'))
        .join(' | ') + ' |')
      formatted.splice(1, 0, '| ' + Array.from(rows[0].cells, () => '---').join(' | ') + ' |')
      return '\n\n' + formatted.join('\n') + '\n\n'
    },
  })
  const root = snapshot.cloneNode(true) as HTMLElement
  cleanReaderCopyContent(root)
  return turndown.turndown(root)
}
