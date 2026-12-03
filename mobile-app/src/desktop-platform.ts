import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core'
import {
  extractLocalMarkdownImageSources,
  extractLocalMarkdownMediaSources,
  isVideoPath,
  normalizeResourceKey,
} from './markdown-media'
import { Capacitor } from '@capacitor/core'
import { listen } from '@tauri-apps/api/event'
import { join } from '@tauri-apps/api/path'
import { open, save } from '@tauri-apps/plugin-dialog'
import { readFile, writeFile } from '@tauri-apps/plugin-fs'
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import type {
  DesktopFileChange,
  WorkspaceIndexState,
  WorkspaceRecord,
  WorkspaceSearchHit,
  WorkspaceTreeNode,
} from './domain-models'
export { desktopDocumentId } from './desktop-identity'

export type DesktopOpenRequest = {
  path: string
  fileName: string
  size: number
  source: 'launch' | 'association' | 'picker' | 'workspace' | 'drop'
}

export type WorkspaceRegistration = Pick<WorkspaceRecord, 'id' | 'name' | 'rootPath' | 'exclusions'>
export type ExternalOpenMode = 'currentWindow' | 'newWindow'
export type DesktopDropClassification = { files: DesktopOpenRequest[]; directories: string[]; rejected: number; message?: string }

export type DesktopDirectoryDocument = {
  path: string
  fileName: string
  size: number
  modifiedAt?: number
}

export type DesktopDirectoryListing = {
  path: string
  name: string
  files: DesktopDirectoryDocument[]
}

export type DesktopDocumentRevision = {
  size: number
  modifiedAtNanos: string
}

export type DesktopImageFile = {
  fileName: string
  bytes: Uint8Array
}

type UnlistenFn = () => void
type RelativeResourcePaths = Record<string, string>

const MAX_RELATIVE_IMAGES = 64
const DOCUMENT_READ_RETRY_DELAYS_MS = [0, 80, 220] as const
const DOCUMENT_STABLE_READ_DELAYS_MS = [120, 240, 480] as const

export type DesktopPlatformDependencies = {
  isTauri: () => boolean
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
  listen: <T>(event: string, handler: (payload: T) => void) => Promise<UnlistenFn>
  openDialog: typeof open
  saveDialog: typeof save
  readFile: typeof readFile
  writeFile: typeof writeFile
  joinPath: typeof join
  openUrl: typeof openUrl
  revealItemInDir: typeof revealItemInDir
}

const defaultDependencies: DesktopPlatformDependencies = {
  isTauri,
  invoke,
  listen: <T>(event: string, handler: (payload: T) => void) =>
    listen<T>(event, ({ payload }) => handler(payload)),
  openDialog: open,
  saveDialog: save,
  readFile,
  writeFile,
  joinPath: join,
  openUrl,
  revealItemInDir,
}

export function createDesktopPlatform(dependencies: DesktopPlatformDependencies = defaultDependencies) {
  const isDesktop = () => dependencies.isTauri()

  const prepareRequest = (path: string, source: DesktopOpenRequest['source']) =>
    dependencies.invoke<DesktopOpenRequest>('prepare_open_request', { path, source })
  const documentFilters = [
    { name: 'Markdown', extensions: ['md', 'markdown', 'mdown'] },
    { name: 'HTML', extensions: ['html', 'htm', 'xhtml'] },
    { name: 'ZIP 文档包', extensions: ['zip'] },
  ]

  return {
    isDesktop,

    applyRuntimeMarker() {
      let runtime = isDesktop() ? 'desktop' : Capacitor.isNativePlatform() ? 'native' : 'web'
      if (import.meta.env.DEV) {
        const previewRuntime = new URLSearchParams(window.location.search).get('runtime')
        if (previewRuntime === 'desktop' || previewRuntime === 'native' || previewRuntime === 'web') {
          runtime = previewRuntime
        }
      }
      document.documentElement.dataset.runtime = runtime
    },

    async pickDocument(): Promise<DesktopOpenRequest | null> {
      if (!isDesktop()) return null
      const selected = await dependencies.openDialog({
        multiple: false,
        directory: false,
        title: '打开 Markdown 或 HTML 文件',
        filters: documentFilters,
      })
      if (!selected || Array.isArray(selected)) return null
      return prepareRequest(selected, 'picker')
    },

    async pickDocuments(): Promise<DesktopOpenRequest[]> {
      if (!isDesktop()) return []
      const selected = await dependencies.openDialog({ multiple: true, title: '打开文档', filters: documentFilters })
      if (!selected) return []
      const prepared = await Promise.allSettled([selected].flat().map((path) => prepareRequest(path, 'picker')))
      const rejected = prepared.find((item) => item.status === 'rejected')
      const requests = prepared.flatMap((item) => item.status === 'fulfilled' ? [item.value] : [])
      if (!requests.length && rejected) throw rejected.reason
      return [...new Map(requests.map((request) => [request.path, request])).values()]
    },

    async prepareDocument(path: string, source: DesktopOpenRequest['source'] = 'drop') {
      if (!isDesktop()) throw new Error('桌面文件接口不可用')
      return prepareRequest(path, source)
    },

    async pickWorkspaceDirectory(): Promise<string | null> {
      if (!isDesktop()) return null
      const selected = await dependencies.openDialog({
        multiple: false,
        directory: true,
        recursive: true,
        title: '选择资料目录',
      })
      return selected && !Array.isArray(selected) ? selected : null
    },

    async registerWorkspace(input: WorkspaceRegistration): Promise<WorkspaceRecord> {
      return dependencies.invoke<WorkspaceRecord>('register_workspace', { input })
    },

    async restoreWorkspaces(inputs: WorkspaceRegistration[]): Promise<WorkspaceRecord[]> {
      if (!isDesktop() || inputs.length === 0) return []
      return dependencies.invoke<WorkspaceRecord[]>('restore_workspaces', { inputs })
    },

    async removeWorkspace(workspaceId: string) {
      if (!isDesktop()) return
      await dependencies.invoke<void>('remove_workspace', { workspaceId })
    },

    async listWorkspaceChildren(workspaceId: string, relativePath = ''): Promise<WorkspaceTreeNode[]> {
      if (!isDesktop()) return []
      return dependencies.invoke<WorkspaceTreeNode[]>('list_workspace_children', { workspaceId, relativePath })
    },

    async openWorkspaceDocument(workspaceId: string, relativePath: string): Promise<DesktopOpenRequest> {
      return dependencies.invoke<DesktopOpenRequest>('prepare_workspace_open', { workspaceId, relativePath })
    },

    async startWorkspaceIndex(workspaceId: string) {
      await dependencies.invoke<void>('start_workspace_index', { workspaceId })
    },

    async cancelWorkspaceIndex(workspaceId: string) {
      await dependencies.invoke<void>('cancel_workspace_index', { workspaceId })
    },

    async searchWorkspaces(query: string, workspaceIds: string[], limit = 50): Promise<WorkspaceSearchHit[]> {
      if (!isDesktop()) return []
      return dependencies.invoke<WorkspaceSearchHit[]>('search_workspace', { query, workspaceIds, limit })
    },

    listenForWorkspaceIndex(handler: (state: WorkspaceIndexState) => void): Promise<UnlistenFn> {
      if (!isDesktop()) return Promise.resolve(() => undefined)
      return dependencies.listen<WorkspaceIndexState>('workspace-index-progress', handler)
    },

    listenForWorkspaceChanges(handler: (workspaceId: string) => void): Promise<UnlistenFn> {
      if (!isDesktop()) return Promise.resolve(() => undefined)
      return dependencies.listen<string>('workspace-files-changed', handler)
    },

    async removeZipArchive(storageId: string) {
      if (!isDesktop()) return
      await dependencies.invoke('remove_zip_archive', { storageId })
    },

    async importZipArchive(path: string) {
      if (!isDesktop()) throw new Error('桌面文件接口不可用')
      return dependencies.invoke<{
        storageId: string
        fileName: string
        size: number
        documents: Array<{ relativePath: string; fileName: string; size: number; path: string }>
      }>('import_zip_archive', { path })
    },

    async readDocument(request: DesktopOpenRequest) {
      let lastError: unknown
      for (const delay of DOCUMENT_READ_RETRY_DELAYS_MS) {
        if (delay > 0) await new Promise((resolve) => window.setTimeout(resolve, delay))
        try {
          return await dependencies.readFile(request.path)
        } catch (error) {
          lastError = error
        }
      }
      throw lastError
    },

    async readStableDocument(request: DesktopOpenRequest) {
      let lastError: unknown = new Error('文件仍在写入，暂时无法获得稳定内容')
      for (const delay of DOCUMENT_STABLE_READ_DELAYS_MS) {
        try {
          const before = await dependencies.invoke<DesktopDocumentRevision>('get_document_revision', {
            documentPath: request.path,
          })
          await new Promise((resolve) => window.setTimeout(resolve, delay))
          const settled = await dependencies.invoke<DesktopDocumentRevision>('get_document_revision', {
            documentPath: request.path,
          })
          if (!sameDocumentRevision(before, settled)) continue

          const bytes = await dependencies.readFile(request.path)
          const after = await dependencies.invoke<DesktopDocumentRevision>('get_document_revision', {
            documentPath: request.path,
          })
          if (bytes.length === after.size && sameDocumentRevision(settled, after)) return bytes
          lastError = new Error('文件在读取过程中再次发生变化')
        } catch (error) {
          lastError = error
        }
      }
      throw lastError
    },

    async getDocumentRevision(documentPath: string): Promise<DesktopDocumentRevision> {
      if (!isDesktop()) throw new Error('桌面文件接口不可用')
      return dependencies.invoke<DesktopDocumentRevision>('get_document_revision', { documentPath })
    },

    async loadMarkdownResources(documentPath: string, content: string): Promise<Record<string, string>> {
      if (!isDesktop()) return {}
      const imageSources = extractLocalMarkdownImageSources(content).slice(0, MAX_RELATIVE_IMAGES)
      const videoSources = extractLocalMarkdownMediaSources(content).slice(0, MAX_RELATIVE_IMAGES)
      const relativePaths = [...new Set([...imageSources, ...videoSources])]
      if (relativePaths.length === 0) return {}
      const resolved = await dependencies.invoke<RelativeResourcePaths>('resolve_relative_resources', {
        documentPath,
        relativePaths,
      })
      const resources = await Promise.all(Object.entries(resolved).map(async ([source, path]) => {
        const key = normalizeResourceKey(source)
        if (isVideoPath(source)) {
          return [key, toDesktopAssetUrl(path)] as const
        }
        const bytes = await dependencies.readFile(path)
        return [key, bytesToImageDataUrl(bytes, path)] as const
      }))
      return Object.fromEntries(resources)
    },

    async resolveMarkdownResourcePaths(documentPath: string, content: string): Promise<string[]> {
      if (!isDesktop()) return []
      const imageSources = extractLocalMarkdownImageSources(content).slice(0, MAX_RELATIVE_IMAGES)
      const videoSources = extractLocalMarkdownMediaSources(content).slice(0, MAX_RELATIVE_IMAGES)
      const relativePaths = [...new Set([...imageSources, ...videoSources])]
      if (relativePaths.length === 0) return []
      const resolved = await dependencies.invoke<RelativeResourcePaths>('resolve_relative_resources', {
        documentPath,
        relativePaths,
      })
      return Object.entries(resolved)
        .filter(([source]) => !isVideoPath(source))
        .map(([, path]) => path)
    },

    async watchDocument(documentId: string, documentPath: string, resourcePaths: string[] = []) {
      if (!isDesktop()) return
      await dependencies.invoke<void>('watch_document', { documentId, documentPath, resourcePaths })
    },

    async unwatchDocument(documentId: string) {
      if (!isDesktop()) return
      await dependencies.invoke<void>('unwatch_document', { documentId })
    },

    listenForFileChanges(handler: (change: DesktopFileChange) => void): Promise<UnlistenFn> {
      if (!isDesktop()) return Promise.resolve(() => undefined)
      return dependencies.listen<DesktopFileChange>('desktop-file-changed', handler)
    },

    async listenForDrops(handler: (paths: string[]) => void): Promise<UnlistenFn> {
      if (!isDesktop()) return () => undefined
      const { getCurrentWebview } = await import('@tauri-apps/api/webview')
      return getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === 'drop') handler(event.payload.paths)
      })
    },

    async classifyDropPaths(paths: string[]): Promise<DesktopDropClassification> {
      if (!isDesktop()) return { files: [], directories: [], rejected: paths.length }
      return dependencies.invoke<DesktopDropClassification>('classify_drop_paths', { paths })
    },

    async listDirectoryDocuments(path: string): Promise<DesktopDirectoryListing> {
      if (!isDesktop()) return { path: '', name: '', files: [] }
      return dependencies.invoke<DesktopDirectoryListing>('list_directory_documents', { path })
    },

    async takePendingOpenRequests(): Promise<DesktopOpenRequest[]> {
      if (!isDesktop()) return []
      return dependencies.invoke<DesktopOpenRequest[]>('take_pending_open_requests')
    },

    async listenForOpenRequests(handler: (request: DesktopOpenRequest) => Promise<void> | void): Promise<UnlistenFn> {
      if (!isDesktop()) return () => undefined
      let chain = Promise.resolve()
      let disposed = false
      const drain = async () => {
        if (disposed) return
        const requests = await dependencies.invoke<DesktopOpenRequest[]>('take_pending_open_requests')
        for (const request of requests) {
          if (disposed) return
          await handler(request)
        }
      }
      const scheduleDrain = () => {
        chain = chain.then(drain).catch(() => undefined)
      }
      const unlisten = await dependencies.listen<void>('desktop-open-requested', scheduleDrain)
      // Register the event listener first, then consume startup requests. This
      // closes the gap where Explorer could deliver a second file between the
      // initial queue read and event subscription.
      try {
        await drain()
      } catch (error) {
        disposed = true
        unlisten()
        throw error
      }
      return () => {
        disposed = true
        unlisten()
      }
    },

    async saveOriginal(bytes: Uint8Array, fileName: string): Promise<boolean> {
      if (!isDesktop()) return false
      const extension = fileName.includes('.') ? fileName.split('.').pop() ?? '' : ''
      const path = await dependencies.saveDialog({
        title: '导出原文件',
        defaultPath: fileName,
        filters: extension ? [{ name: '原文件', extensions: [extension] }] : undefined,
      })
      if (!path) return false
      await dependencies.writeFile(path, bytes)
      return true
    },

    async saveTextFile(text: string, fileName: string): Promise<boolean> {
      if (!isDesktop()) return false
      const path = await dependencies.saveDialog({
        title: '导出批注摘要',
        defaultPath: fileName,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (!path) return false
      await dependencies.writeFile(path, new TextEncoder().encode(text))
      return true
    },

    async saveImages(images: DesktopImageFile[]): Promise<boolean> {
      if (!isDesktop() || images.length === 0) return false
      if (images.length === 1) {
        const path = await dependencies.saveDialog({
          title: '导出图片',
          defaultPath: images[0].fileName,
          filters: [{ name: 'PNG 图片', extensions: ['png'] }],
        })
        if (!path) return false
        await dependencies.writeFile(path, images[0].bytes)
        return true
      }

      const directory = await dependencies.openDialog({
        directory: true,
        multiple: false,
        recursive: false,
        title: '选择分页图片保存目录',
      })
      if (!directory || Array.isArray(directory)) return false
      for (const image of images) {
        await dependencies.writeFile(await dependencies.joinPath(directory, image.fileName), image.bytes)
      }
      return true
    },

    async openExternalLink(url: string): Promise<void> {
      if (!/^https?:\/\//i.test(url)) return
      if (isDesktop()) {
        await dependencies.openUrl(url)
      } else {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    },

    async revealInFileManager(path: string): Promise<boolean> {
      if (!isDesktop() || !path) return false
      await dependencies.revealItemInDir(path)
      return true
    },

    async getHtmlOpenWith(): Promise<boolean> {
      if (!isDesktop()) return false
      return dependencies.invoke<boolean>('get_html_open_with')
    },

    async setHtmlOpenWith(enabled: boolean): Promise<boolean> {
      if (!isDesktop()) return false
      return dependencies.invoke<boolean>('set_html_open_with', { enabled })
    },

    async addRecentDocument(path: string): Promise<void> {
      if (!isDesktop()) return
      await dependencies.invoke<void>('add_recent_document', { path })
    },

    async currentWindowLabel(): Promise<string> {
      if (!isDesktop()) return 'main'
      const { getCurrentWindow } = await import('@tauri-apps/api/window')
      return getCurrentWindow().label
    },

    async openInNewWindow(path: string): Promise<void> {
      if (!isDesktop()) return
      await dependencies.invoke<void>('open_reader_window', { path })
    },

    async getExternalOpenMode(): Promise<ExternalOpenMode> {
      if (!isDesktop()) return 'currentWindow'
      return dependencies.invoke<ExternalOpenMode>('get_external_open_mode')
    },

    async setExternalOpenMode(mode: ExternalOpenMode): Promise<void> {
      if (!isDesktop()) return
      await dependencies.invoke<void>('set_external_open_mode', { mode })
    },

    async setWindowDocument(path: string | null, title: string): Promise<void> {
      if (!isDesktop()) return
      await dependencies.invoke<void>('set_window_document', { path, title })
    },

    async currentWindowDocument(): Promise<string | null> {
      if (!isDesktop()) return null
      return dependencies.invoke<string | null>('current_window_document')
    },

    bootDocumentPath() {
      return bootDocumentPath()
    },
  }
}

export function bootDocumentPath() {
  const value = (globalThis as { __LIGHTPAGE_DOCUMENT_PATH__?: unknown }).__LIGHTPAGE_DOCUMENT_PATH__
  return typeof value === 'string' && value.length > 0 ? value : null
}

function sameDocumentRevision(left: DesktopDocumentRevision, right: DesktopDocumentRevision) {
  return left.size === right.size && left.modifiedAtNanos === right.modifiedAtNanos
}

export const desktopPlatform = createDesktopPlatform()

export { extractLocalMarkdownImageSources, extractLocalMarkdownMediaSources } from './markdown-media'

function toDesktopAssetUrl(path: string) {
  try {
    return convertFileSrc(path)
  } catch {
    return `asset://${path}`
  }
}

function bytesToImageDataUrl(bytes: Uint8Array, path: string) {
  const extension = path.split(/[\\/]/).pop()?.split('.').pop()?.toLowerCase()
  const mimeType = extension === 'png'
    ? 'image/png'
    : extension === 'gif'
      ? 'image/gif'
      : extension === 'webp'
        ? 'image/webp'
        : 'image/jpeg'
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return `data:${mimeType};base64,${btoa(binary)}`
}
