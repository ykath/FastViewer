import { expect, it } from 'vitest'
import { markdownPdfTitle } from './export-capture'

it('uses the Markdown basename for native PDF save suggestions', () => {
  expect(markdownPdfTitle('报告.最终版.MD')).toBe('报告.最终版')
  expect(markdownPdfTitle('目录/说明.markdown')).toBe('说明')
  expect(markdownPdfTitle('C:\\测试\\指南.mdown')).toBe('指南')
})
