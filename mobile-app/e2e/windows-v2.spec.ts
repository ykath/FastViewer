import { expect, test } from '@playwright/test'

const paths = ['C:\\Reader\\guide.md', 'C:\\Reader\\notes.md']
const longCell = 'long-url-segment-'.repeat(22)
const fixture = [
  '# Upgrade guide', '',
  '| Method | Kind | Details | Target | Status | Locale | Owner |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  `| Install | EXE | ${longCell} | Windows | Ready | 中文 | Release |`, '',
  '| Other | Value |', '| --- | --- |', '| Neighbor | Omit me |', '',
].join('\n')

test('Windows multi-open, per-tab reading state, responsive table copy and settings restore', async ({ page }) => {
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
          if (command === 'list_directory_documents') return { path: 'C:\\Reader', name: 'Reader', files: [] }
          if (command === 'get_external_open_mode') return 'currentWindow'
          if (command === 'get_html_open_with') return false
          if (command === 'take_pending_open_requests') return []
          if (command === 'resolve_relative_resource_paths') return {}
          if (command === 'plugin:event|listen') return callbackId
        },
      },
    })
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        write: async ([item]: ClipboardItem[]) => {
          const text = await (await item.getType('text/plain')).text()
          const html = await (await item.getType('text/html')).text()
          Object.assign(window, { copiedTable: { text, html } })
        },
      },
    })
  }, { files: paths, markdown: fixture })

  await page.goto('/')
  await page.getByRole('button', { name: '打开文件', exact: true }).click()
  const tabs = page.getByRole('navigation', { name: '已打开文档' })
  const guide = tabs.getByRole('button', { name: 'guide.md', exact: true })
  const notes = tabs.getByRole('button', { name: 'notes.md', exact: true })
  await expect(tabs.locator('.windows-tab-name')).toHaveText(['guide.md', 'notes.md'])
  await expect(notes).toHaveAttribute('aria-current', 'true')
  await guide.click()
  await expect(page.getByRole('heading', { name: 'Upgrade guide' })).toBeVisible()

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
  await page.getByRole('button', { name: '文件与启动', exact: true }).click()
  await page.getByRole('button', { name: /启动时恢复上次标签/ }).click()
  await page.getByRole('button', { name: '返回阅读' }).click()
  await expect(guide).toHaveAttribute('aria-current', 'true')
  await page.reload()
  await expect(guide).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm')
})
