import { useEffect, useRef } from 'react'
import { FileCode2, FileText, Plus, X } from 'lucide-react'
import type { DocumentRecord } from './document-types'

export function DesktopTabs({ tabs, active, onSelect, onClose, onOpen }: {
  tabs: DocumentRecord[]
  active: string
  onSelect: (document: DocumentRecord) => void
  onClose: (id: string) => void
  onOpen: () => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const open = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(false)
  useEffect(() => {
    const selected = list.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (moveFocus.current) {
      moveFocus.current = false
      ;(selected ?? open.current)?.focus()
    }
  }, [active, tabs.length])

  return <nav className="windows-tab-strip" aria-label="已打开文档">
    <div className="windows-tab-list" ref={list}>
      {tabs.map((item) => <div key={item.id} className={`windows-tab${active === item.id ? ' selected' : ''}`}>
        <button className="windows-tab-name" type="button" title={item.sourceUri ?? item.archiveRelativePath ?? item.fileName} aria-current={active === item.id ? 'true' : undefined} onClick={() => onSelect(item)}>
          {item.fileType === 'html' ? <FileCode2 size={15} /> : <FileText size={15} />}
          <span>{item.fileName}</span>
        </button>
        <button className="windows-tab-close" type="button" aria-label={`关闭 ${item.fileName}`} onClick={() => {
          moveFocus.current = true
          onClose(item.id)
        }}><X size={15} /></button>
      </div>)}
    </div>
    <button className="windows-tab-add icon-button" ref={open} type="button" title="打开文件 (Ctrl+O)" aria-label="打开新标签" onClick={onOpen}><Plus size={18} /></button>
  </nav>
}
