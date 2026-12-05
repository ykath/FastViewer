// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { buildRichTextPayload } from '../rich-text-copy'
import { cloneReaderSelection } from './selection-copy'
import { selectionToMarkdown } from './selection-markdown'

function selection(html: string, start: NodeFilterText, end: NodeFilterText) {
  const root = document.createElement('article')
  root.innerHTML = html
  const range = document.createRange()
  range.setStart(root.querySelector(start[0])!.firstChild!, start[1])
  range.setEnd(root.querySelector(end[0])!.firstChild!, end[1])
  return cloneReaderSelection(root, range)
}

type NodeFilterText = [selector: string, offset: number]

describe('reader Selection copy', () => {
  it('keeps the exact selected text and its markup within a nested inline span', async () => {
    const snapshot = selection('<p>段首<strong><mark data-annotation-id="an">甲乙丙丁</mark></strong>段尾</p>', ['mark', 1], ['mark', 3])
    const payload = await buildRichTextPayload(snapshot, '', { fragment: true })
    expect(payload.text).toBe('乙丙')
    expect(payload.html).toMatch(/<strong[^>]*>乙丙<\/strong>/)
    expect(payload.html).not.toContain('<mark')
    expect(selectionToMarkdown(snapshot)).toBe('**乙丙**')
  })

  it('preserves list structure and fenced code across blocks and excludes reader controls', async () => {
    const snapshot = selection(
      '<p class="start">开头留下</p><ul><li>第一层<ul><li>第二层</li></ul></li></ul><button data-reader-control>复制</button>' +
      '<pre><code class="language-js">let n = 1;\n</code></pre><p class="end">结尾省略</p>',
      ['.start', 2], ['.end', 2],
    )
    const markdown = selectionToMarkdown(snapshot)
    expect(markdown).toContain('留下')
    expect(markdown).toContain('-   第二层')
    expect(markdown).toContain('```js\nlet n = 1;\n```')
    expect(markdown).toMatch(/结尾$/)
    expect(markdown).not.toMatch(/开头|省略|复制/)
  })

  it('uses Markdown for whole tables and excerpts for partially selected cells', () => {
    const table = '<table><thead><tr><th>列一</th><th>列二</th></tr></thead><tbody><tr><td>甲乙</td><td>丙丁</td></tr></tbody></table>'
    const root = document.createElement('article')
    root.innerHTML = table
    const range = document.createRange()
    range.selectNodeContents(root)
    expect(selectionToMarkdown(cloneReaderSelection(root, range))).toBe('| 列一 | 列二 |\n| --- | --- |\n| 甲乙 | 丙丁 |')
    const partial = selection(table, ['td', 1], ['td:last-child', 1])
    expect(selectionToMarkdown(partial)).toBe('乙 · 丙')
  })
})
