import { expect, test, type Page } from '@playwright/test'

const paths = ['C:\\Reader\\guide.md', 'C:\\Reader\\notes.md']
const longCell = 'long-url-segment-'.repeat(22)
const fixture = [
  '# Upgrade guide', '',
  '| Method | Kind | Details | Target | Status | Locale | Owner |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  `| Install | EXE | ${longCell} | Windows | Ready | 中文 | Release |`, '',
  '| Other | Value |', '| --- | --- |', '| Neighbor | Omit me |', '',
].join('\n')

async function mockDesktop(page: Page, markdown = fixture) {
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.addInitScript(({ files, markdown }) => {
    const contents = new Map([[files[0], markdown], [files[1], '# Notes archive\n\nSeparate document.']])
    let callbackId = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => ++callbackId,
        invoke: async (command: string, args: { path?: string } = {}) => {
          const path = args.path ?? ''
          if (command === 'plugin:dialog|open') return files
          if (command === 'prepare_open_request') return { path, fileName: path.split('\\').at(-1), size: contents.get(path)?.length ?? 0, source: 'picker' }
          if (command === 'plugin:fs|read_file') return [...new TextEncoder().encode(contents.get(path) ?? '')]
          if (command === 'get_document_revision') return { size: 0, modifiedAtNanos: '1' }
          if (command === 'list_directory_documents') return {
            path: 'C:\\Reader', name: 'Reader',
            files: files.map((file) => ({ path: file, fileName: file.split('\\').at(-1), size: 7, modifiedAt: 0 })),
          }
          if (command === 'get_external_open_mode') return 'currentWindow'
          if (command === 'take_pending_open_requests') return []
          if (command === 'resolve_relative_resource_paths') return {}
          if (command === 'plugin:event|listen') return callbackId
        },
      },
    })
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => { Object.assign(window, { copiedSelection: text }) },
        write: async ([item]: ClipboardItem[]) => {
          const text = await (await item.getType('text/plain')).text()
          const html = await (await item.getType('text/html')).text()
          Object.assign(window, { copiedTable: { text, html } })
        },
      },
    })
  }, { files: paths, markdown })
}

test('Windows multi-open, per-tab reading state, responsive table copy and settings restore', async ({ page }) => {
  await mockDesktop(page)
  await page.goto('/')
  await page.getByRole('button', { name: '打开文件', exact: true }).click()
  const tabs = page.getByRole('navigation', { name: '已打开文档' })
  const guide = tabs.getByRole('button', { name: 'guide.md', exact: true })
  const notes = tabs.getByRole('button', { name: 'notes.md', exact: true })
  await expect(tabs.locator('.windows-tab-name')).toHaveText(['guide.md', 'notes.md'])
  await expect(notes).toHaveAttribute('aria-current', 'true')
  const toolbar = page.locator('.reader-header')
  await expect(toolbar).toHaveCSS('top', '44px')
  await expect(toolbar).toHaveCSS('height', '40px')
  await expect(toolbar.locator('.reader-title')).toBeHidden()
  await expect(page.locator('.reader-status')).toHaveCount(0)
  await expect(toolbar.locator('.desktop-toolbar-button')).toHaveText(['查找', '目录', 'UTF-8', '文件操作'])
  const encodingButton = toolbar.getByRole('button', { name: /编码设置/ })
  const encodingButtonBox = (await encodingButton.boundingBox())!
  await encodingButton.click()
  const encodingPopover = page.getByRole('dialog', { name: '编码设置' })
  await expect(encodingPopover).toHaveClass('desktop-popover')
  const encodingPopoverBox = (await encodingPopover.boundingBox())!
  expect(Math.abs(encodingPopoverBox.x + encodingPopoverBox.width - encodingButtonBox.x - encodingButtonBox.width)).toBeLessThan(2)
  expect(encodingPopoverBox.y).toBeCloseTo(encodingButtonBox.y + encodingButtonBox.height + 6, 0)
  await encodingPopover.getByRole('button', { name: '关闭' }).click()
  await expect(page.locator('.reader-tool-toggle')).toHaveCount(0)
  await guide.click()
  await expect(page.getByRole('heading', { name: 'Upgrade guide' })).toBeVisible()
  await page.getByRole('tab', { name: '当前目录' }).click()
  const directory = page.getByLabel('当前目录文档')
  await expect(directory.getByRole('button', { name: /notes.md/ })).toBeVisible()
  await expect(directory.getByRole('button', { name: /新窗口/ })).toHaveCount(0)
  await directory.getByRole('button', { name: /notes.md/ }).click()
  await expect(notes).toHaveAttribute('aria-current', 'true')
  await guide.click()


  const table = page.locator('.windows-markdown-table').first()
  await expect(table).not.toHaveClass(/stacked/)
  await page.setViewportSize({ width: 720, height: 900 })
  await expect(table).toHaveClass(/stacked/)
  const dimensions = await table.evaluate((block) => ({ client: block.clientWidth, scroll: block.scrollWidth }))
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1)
  await table.getByRole('button', { name: '复制表格' }).click()
  await expect(table.getByRole('status')).toHaveText('已复制表格')
  const payload = await page.evaluate(() => (window as unknown as { copiedTable: { text: string; html: string } }).copiedTable)
  expect(payload.text).toBe(`Method\tKind\tDetails\tTarget\tStatus\tLocale\tOwner\r\nInstall\tEXE\t${longCell}\tWindows\tReady\t中文\tRelease`)
  expect(payload.html).toContain('<table')
  expect(payload.html).not.toContain('Omit me')

  await page.keyboard.press('Control+f')
  const find = page.locator('.search-panel input')
  await find.fill('Windows')
  await expect(page.locator('mark.search-hit').first()).toBeVisible()
  await page.keyboard.press('Control+Tab')
  await expect(notes).toHaveAttribute('aria-current', 'true')
  await expect(find).toHaveCount(0)
  await tabs.getByRole('button', { name: '关闭 notes.md' }).click()
  await expect(guide).toHaveAttribute('aria-current', 'true')
  await expect(find).toHaveValue('Windows')
  await expect(notes).toHaveCount(0)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '暖纸', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm')
  await page.getByRole('button', { name: '阅读排版', exact: true }).click()
  await expect(page.getByText('音量键翻页', { exact: true })).toHaveCount(0)
  const floatingBall = page.getByRole('button', { name: /显示阅读浮动球/ })
  await expect(floatingBall).toContainText('关闭')
  await floatingBall.click()
  await page.getByRole('button', { name: '文件与启动', exact: true }).click()
  await page.getByRole('button', { name: /启动时恢复上次标签/ }).click()
  await page.getByRole('button', { name: '返回阅读' }).click()
  await expect(guide).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('button', { name: '展开阅读工具' })).toBeVisible()
  await page.reload()
  await expect(guide).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm')
  await expect(page.getByRole('button', { name: '展开阅读工具' })).toBeVisible()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '阅读排版', exact: true }).click()
  await floatingBall.click()
  await page.getByRole('button', { name: '返回阅读' }).click()
  await expect(page.locator('.reader-tool-toggle')).toHaveCount(0)
})

test('Windows selection copies rich text, Markdown and HTML from a stable range', async ({ page }, testInfo) => {
  await mockDesktop(page, '# Selection guide\n\n起始**甲乙丙丁**末尾\n\n第二段 [保留链接](https://example.com)\n')
  await page.goto('/')
  await page.getByRole('button', { name: '打开文件', exact: true }).click()
  await page.getByRole('button', { name: 'guide.md', exact: true }).click()
  const paragraph = page.locator('.reader-content p').first()
  await expect(paragraph).toBeVisible()
  const toolbar = page.getByRole('toolbar', { name: '所选文字操作' })
  const select = async () => {
    await paragraph.evaluate((p) => {
      const range = document.createRange()
      range.setStart(p.querySelector('strong')!.firstChild!, 1)
      range.setEnd(p.nextElementSibling!.querySelector('a')!.firstChild!, 2)
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
      p.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    const menu = toolbar.getByRole('button', { name: '复制为' })
    await expect(menu).toBeVisible()
    await menu.focus()
    await page.keyboard.press('Enter')
  }

  await select()
  await toolbar.getByRole('button', { name: '富文本' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { copiedTable?: { html: string } }).copiedTable?.html))
    .toContain('>保留</a>')
  const richHtml = await page.evaluate(() => (window as unknown as { copiedTable: { html: string } }).copiedTable.html)
  await testInfo.attach('selection-rich', { body: richHtml, contentType: 'text/html' })
  await select()
  await toolbar.getByRole('button', { name: 'Markdown', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { copiedSelection?: string }).copiedSelection))
    .toBe('**乙丙丁**末尾\n\n第二段 [保留](https://example.com)')
  await select()
  await toolbar.getByRole('button', { name: 'HTML', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { copiedSelection?: string }).copiedSelection))
    .toMatch(/^<p[^>]*><strong[^>]*>乙丙丁<\/strong>末尾<\/p>/)
  await select()
  await page.getByRole('button', { name: 'notes.md', exact: true }).click()
  await expect(toolbar).toHaveCount(0)
})

test('Windows PDF print frame uses selected theme and repeats table headers', async ({ page, context, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'Chromium PDF export is needed')
  test.setTimeout(90_000)
  const markdown = [
    '# Themed print', '', 'Formula $E = mc^2$', '',
    '| 新字段 | 类型与缺省值 | 单位 | 用途 |', '| --- | --- | --- | --- |',
    '| `CTDIvolPerSecond` | `FLOAT NULL DEFAULT NULL` | mGy/s | 单次扫描 CTDIvol 速率通知值 |',
    '| `DLPPerSecond` | `FLOAT NULL DEFAULT NULL` | mGy·cm/s | 单次扫描 DLP 速率通知值 |', '',
    '| A | B | C | D | E | F | G | H |', '| --- | --- | --- | --- | --- | --- | --- | --- |',
    '| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |', '| 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |', '',
    '| Repeated header | Values |', '| --- | --- |',
    ...Array.from({ length: 85 }, (_, index) => '| Row ' + (index + 1) + ' | 中文 ' + 'test '.repeat(9) + '|'),
    '', '```mermaid', 'flowchart LR', 'A[Begin] --> B[Ready]', '```', '',
  ].join('\n')
  await mockDesktop(page, markdown)
  await page.setViewportSize({ width: 960, height: 900 })
  await page.addInitScript(() => {
    const append = document.body?.appendChild ?? Node.prototype.appendChild
    Node.prototype.appendChild = function <T extends Node>(node: T): T {
      if (node instanceof HTMLIFrameElement && node.srcdoc.includes('print-reader')) {
        node.addEventListener('load', () => {
          node.contentWindow!.print = () => Object.assign(window, {
            printedHtml: node.srcdoc, printedTitle: document.title, frameTitle: node.contentDocument?.title,
          })
        }, { once: true })
      }
      return append.call(this, node) as T
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: '打开文件', exact: true }).click()
  await page.getByRole('button', { name: 'guide.md', exact: true }).click()
  const preview = await context.newPage()
  const cases = [
    { label: 'Tokyo Night Storm', theme: 'tokyo-night-storm', mode: 'plain', paper: 'rgb(255, 255, 255)', printSize: '11', pixels: '14.6667px' },
    { label: 'Rosé Pine Dawn', theme: 'rose-pine-dawn', mode: 'theme', paper: 'rgb(255, 250, 243)', printSize: '10', pixels: '13.3333px' },
    { label: 'Tokyo Night Storm', theme: 'tokyo-night-storm', mode: 'theme', paper: 'rgb(36, 40, 59)', printSize: 'reader', pixels: '18px' },
    { label: '高对比', theme: 'contrast', mode: 'theme', paper: 'rgb(5, 5, 5)', printSize: '12', pixels: '16px' },
  ]
  for (const { label, theme, mode, paper, printSize, pixels } of cases) {
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await page.getByRole('button', { name: label, exact: true }).click()
    await expect(page.getByLabel('阅读主题预览')).toContainText(label)
    await page.getByRole('button', { name: '打印', exact: true }).click()
    const style = page.getByRole('combobox', { name: '打印样式' })
    const font = page.getByRole('combobox', { name: '打印字号' })
    if (mode === 'plain') {
      await expect(style).toHaveValue('plain')
      await expect(font).toHaveValue('11')
    } else {
      await style.selectOption(mode)
      await font.selectOption(printSize)
    }
    if (printSize === 'reader') {
      await page.getByRole('button', { name: '阅读排版', exact: true }).click()
      await page.getByRole('button', { name: /字号档位/ }).click()
    }
    await page.getByRole('button', { name: '返回阅读' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await page.evaluate(() => Object.assign(window, { printedHtml: '' }))
    await page.getByRole('button', { name: '文件操作', exact: true }).click()
    await page.getByRole('button', { name: '导出 PDF', exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { printedHtml?: string }).printedHtml), { timeout: 20_000 })
      .toContain('data-theme="' + (mode === 'plain' ? 'light' : theme) + '"')
    expect(await page.evaluate(() => {
      const { printedTitle, frameTitle } = window as unknown as { printedTitle: string; frameTitle: string }
      return [printedTitle, frameTitle]
    })).toEqual(['guide', 'guide'])
    const frame = page.frameLocator('iframe[srcdoc]')
    await expect(frame.locator('body')).toHaveCSS('background-color', paper)
    await expect(frame.locator('.reader-content')).toHaveCSS('font-size', pixels)
    if (mode === 'plain') {
      await expect(frame.locator('.mermaid-svg svg .node .label-container').first()).toHaveCSS('fill', 'rgb(227, 241, 252)')
    }
    await expect(frame.locator('.windows-markdown-table').nth(1)).toHaveClass(/stacked/)
    const tables = frame.locator('.markdown-table-wrap table')
    await expect(tables).toHaveCount(3)
    for (const table of await tables.all()) {
      await expect(table).toHaveCSS('border-collapse', 'separate')
      const rightInset = await table.evaluate((element) => element.parentElement!.getBoundingClientRect().right - element.getBoundingClientRect().right)
      expect(rightInset).toBeGreaterThanOrEqual(1.5)
      await expect(table.locator('thead')).toHaveCSS('display', 'table-header-group')
      await expect(table.locator('th').last()).toHaveCSS('border-right-width', '1px')
      const lastCell = table.locator('td').last()
      await expect(lastCell).toHaveCSS('display', 'table-cell')
      await expect(lastCell).toHaveCSS('border-right-width', '1px')
      await expect(lastCell).toHaveCSS('border-bottom-width', '1px')
    }
    await expect(frame.locator('.katex')).toHaveCount(1)
    await expect(frame.locator('.mermaid-svg svg')).toHaveCount(1)
    await expect(frame.locator('[data-reader-control]')).toHaveCount(0)
    const html = await page.evaluate(() => (window as unknown as { printedHtml: string }).printedHtml)
    await preview.goto('/')
    await preview.setContent(html, { waitUntil: 'load' })
    const pdf = await preview.pdf({ path: testInfo.outputPath((mode === 'plain' ? 'white' : theme) + '.pdf'), format: 'A4', printBackground: true, preferCSSPageSize: true })
    expect(pdf.toString('latin1')).toMatch(/\/Count [2-9]\d*/)
    await page.locator('iframe[srcdoc]').evaluate((iframe) => {
      (iframe as HTMLIFrameElement).contentWindow!.dispatchEvent(new Event('afterprint'))
    })
    await expect(page).toHaveTitle('轻页')
  }
  await preview.close()
})

test('Windows hides legacy HTML from recovery, history and full-text results', async ({ page }) => {
  await mockDesktop(page)
  await page.addInitScript(() => {
    const date = new Date().toISOString()
    const base = { encoding: 'UTF-8', sourceType: '测试', inLibrary: true, isFavorite: true, lastOpenedAt: date, createdAt: date, lastReadPosition: 0 }
    localStorage.setItem('lightpage.documents.v2', JSON.stringify([
      { ...base, id: 'legacy-html', fileName: 'legacy.html', fileExtension: 'html', fileType: 'html', fileSize: 30, content: '<p>uniquelegacy</p>' },
      { ...base, id: 'legacy-md', fileName: 'active.md', fileExtension: 'md', fileType: 'markdown', fileSize: 20, content: '# Restored Markdown' },
    ]))
    localStorage.setItem('lightpage.settings.v1', JSON.stringify({ desktopRestoreTabs: true, desktopHtmlOpenWith: true }))
    localStorage.setItem('lightpage.desktop-tabs.v1', JSON.stringify({ ids: ['legacy-html', 'legacy-md'], active: 'legacy-html' }))
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Restored Markdown' })).toBeVisible()
  await expect(page.locator('.windows-tab-name')).toHaveText(['active.md'])
  const persisted = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('lightpage-v3')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('searchText', 'readwrite')
        tx.objectStore('searchText').put({ documentId: 'legacy-html', text: 'legacy.html\nuniquelegacy' })
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      return await new Promise<{ fileName: string }>((resolve, reject) => {
        const request = db.transaction('documents').objectStore('documents').get('legacy-html')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } finally {
      db.close()
    }
  })
  expect(persisted.fileName).toBe('legacy.html')
  await page.getByRole('button', { name: '返回', exact: true }).click()
  await expect(page.getByText('legacy.html', { exact: true })).toHaveCount(0)
  await page.getByRole('searchbox', { name: '搜索文件名或正文' }).fill('uniquelegacy')
  await expect(page.getByText('文件库中没有匹配')).toBeVisible()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('button', { name: '文件与启动', exact: true }).click()
  await expect(page.getByText('HTML 打开方式', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '隐私与存储', exact: true }).click()
  await expect(page.getByText('HTML 外部资源', { exact: true })).toHaveCount(0)
})
