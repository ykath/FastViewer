# 轻页（LightPage）

轻页是一款本地优先的 Markdown / HTML 阅读器，面向 Android 与 Windows。它适合快速打开来自聊天、邮件、文件管理器或本地目录的文档，在不上传正文的前提下完成阅读、搜索、批注、收藏和导出。

![轻页界面](mobile-app/src/assets/hero.png)

## 当前版本状态

Windows 2.0 在 `windows/main` 开发，Android 在 `main` 独立维护。公开安装包按平台发布。

| 平台 | 当前源码版本 | 最新公开 Release | 说明 |
| --- | --- | --- | --- |
| Windows x64 | **2.0.0** | **v1.6.5** | Windows 分支构建安装版、便携版和 SHA-256 校验文件 |
| Android | 以 `main` 为准 | **v1.6.1** | Android 公开版为正式证书签名 APK |

> `v1.6.5` 发布 Windows 构建；Android 请下载 `v1.6.1` 中的 APK。从调试证书安装的旧版本升级到正式签名 APK 时，需要先卸载再安装。

## 下载

请从项目的 [GitHub Releases](https://github.com/ykath/FastViewer/releases) 下载，避免使用来源不明的安装文件。

### Windows 1.6.5

[前往 Windows v1.6.5 发布页](https://github.com/ykath/FastViewer/releases/tag/v1.6.5)：

- [安装版：LightPage_1.6.5_windows-x64-setup.exe](https://github.com/ykath/FastViewer/releases/download/v1.6.5/LightPage_1.6.5_windows-x64-setup.exe)
- [便携版：LightPage_1.6.5_windows-x64.exe](https://github.com/ykath/FastViewer/releases/download/v1.6.5/LightPage_1.6.5_windows-x64.exe)

推荐普通用户使用安装版。便携版依赖目标电脑已安装 Microsoft Edge WebView2 Runtime。

### Android 1.6.1

Android 最新公开安装包位于 [v1.6.1 Release](https://github.com/ykath/FastViewer/releases/tag/v1.6.1)：

- `LightPage_1.6.1_android.apk`

> Android APK 使用正式证书签名。已经安装调试证书版本的设备需要先卸载再安装。Windows 文件尚未进行代码签名，SmartScreen 可能显示安全提示。

## 核心功能

### 跨平台阅读能力

- 打开并阅读 Markdown、HTML 文档，渲染失败时可切换到源码或纯文本兜底视图。
- 支持 GFM 表格、任务列表、删除线、自动链接、代码高亮、KaTeX 数学公式和 Mermaid 图表。
- 根据 Markdown 标题或 HTML 标题自动生成目录，支持章节跳转和当前位置跟随。
- 支持文内搜索、结果高亮、上一处/下一处跳转。
- 提供浅色、深色和跟随系统主题，以及正文字号、代码字号、行高、内容宽度等排版设置。
- 保存最近阅读、收藏、文件库和每份文档的阅读位置。
- 支持复制 Markdown 源文和带标题、列表、表格、代码、链接及图片的富文本，以及图片、分页长图、PDF 和原始文件导出；Android 还可导出批注摘要。
- HTML 默认在安全沙箱内渲染，危险脚本、自动跳转、自动下载和远程资源受到限制。
- 文档正文、搜索词和批注默认只在本机处理，不自动上传到服务器。

### Android 1.5.2

- 支持从其他应用通过 `VIEW`、`SEND`、`SEND_MULTIPLE` 打开文件；请求先复制到应用私有目录，再通过持久化队列按顺序处理，可确认、重试、丢弃并在进程重启后恢复。
- 支持 ZIP / RAR 文档包持久化、SHA-256 去重、条目按需加载、包内目录、上一篇/下一篇和阅读位置恢复；优先打开 README 或 index 文档。
- 支持 Markdown 文本高亮、短批注和书签，可编辑、删除、跳转，并在正文轻微变化后尝试重新定位；无法可靠定位的项目会标记为待重新关联。
- 支持将批注导出为 Markdown 摘要。
- 大文档使用 Worker 生成分块渲染计划，按视口渐进挂载；搜索、目录和批注跳转会主动加载目标块。
- 支持简洁、深色、强调三套分享卡片模板，长内容自动分页，可删除单页并为有效 HTTP/HTTPS 来源生成二维码后调用系统分享。
- 支持点击进入沉浸阅读、右侧边缘呼出目录、双击恢复排版，以及默认关闭的音量键翻页。
- 针对 600 dp / 840 dp 宽度提供平板、横屏和折叠屏布局，并避让折叠铰链区域。
- 提供缓存占用统计与清理入口；解压缓存按 LRU 回收，分享缓存、外部打开队列和低存储场景设有容量保护。

### Windows 1.5.2

- 保持单活动文档阅读模式；左侧阅读栏可在“章节”和“当前目录”之间切换，快速打开同目录的 Markdown / HTML 文档。
- 可将当前目录固定到最左侧导航栏，悬停查看完整路径，并随时取消固定。
- 首页显示文件所在目录，可直接在 Windows 资源管理器中定位文件。
- 支持文件选择、拖放、文件关联和单实例唤起；路径在 Rust 层规范化、去重，并兼容本地路径与 UNC 路径。
- 监听当前文档及其相对资源的外部修改，通过原生事件与文件时间戳双重检测自动刷新；刷新只采用稳定文件快照，并在内容变化时重建 Markdown 正文，避免保存过程中出现瞬时残缺或渲染冲突。文件菜单的“重新加载”及 `Ctrl+R` 可随时手动同步。
- 使用 `Ctrl+Shift+P` 打开命令面板，可执行打开、重新加载、搜索、目录、收藏、主题、字号、导出和关闭等操作。
- 自动保存窗口位置、大小和最大化状态。
- 在设置的“双击文件打开方式”中选择“当前窗口”（默认）或“新窗口”。当前窗口指最近活动的阅读窗口，选择会保存并在所有窗口间共用。
- 可在设置中注册或撤销当前用户级 HTML“打开方式”，并可选择将成功打开的文件写入 Windows 最近文档。
- 1 MB 以上 Markdown 使用安全边界扫描、Worker 分块解析和未变化章节复用，降低大文档更新时的重复渲染。
- 图片和 PDF 导出作为可取消后台任务执行；Mermaid 在 WebView2 可见性事件漏报时会自动兜底绘制。
- 双击 Mermaid 图表可打开全屏查看器，支持 50%–500% 缩放、滚轮缩放、拖拽平移、适应窗口、复制 PNG 图像和 `Esc` 关闭。

## 平台差异与已知限制

| 能力 | Android 1.6.1 | Windows 1.6.5 |
| --- | --- | --- |
| 从其他应用/资源管理器打开 | 支持 Android Intent 与系统分享入口 | 支持文件选择、拖放、文件关联和单实例唤起 |
| ZIP / RAR 文档包 | 支持 ZIP 与 RAR | 支持 ZIP；RAR 会提示先转换为 ZIP |
| 批注、书签、批注摘要 | 支持 | 支持侧栏批注、三色高亮和摘要导出 |
| 本地全文搜索 | 支持文件库正文 | 支持文件库正文，并合并固定目录索引 |
| 分享卡片、系统分享 | 支持 | 以图片、PDF 和原文件导出为主 |
| 同目录文档切换、固定目录 | 不适用 | 支持 |
| Mermaid 全屏缩放查看 | 常规自适应显示 | 支持双击全屏查看 |
| 发布架构 | Android APK | 仅 Windows x64 |

其他限制：

- Windows 2.0 可在同一窗口打开多个文档标签，也可新建独立阅读窗口。在「设置 → 文件与启动」可以开启主窗口标签恢复。
- Windows 只枚举和打开受支持的 Markdown / HTML 文档；目录收藏不是完整的文件管理器或在线工作区。
- Android 的 RAR 解压依赖当前原生库，不支持 RAR5 或加密压缩包；这类文件请转换为 ZIP 或 RAR4。
- HTML 默认采用最小权限沙箱策略；被拦截的脚本或远程资源需要用户明确授权，不能假定任意网页应用都能完整运行。
- Android 1.6.1 使用正式证书签名；Windows 仍未代码签名。调试证书安装的 Android 版本不能直接覆盖正式包。

## 版本变化

### 2.0.0（Windows 开发分支）

- 保留现有阅读界面，首页增加文件分类、固定目录和继续阅读入口，桌面设置按外观、阅读、文件与隐私分组。
- 顶部标签支持批量打开、关闭和键盘切换，各标签单独保留阅读、查找与源码视图状态。
- Markdown 表格根据正文宽度换行，窄窗按行组织内容，每张表可单独复制。新增暖纸与高对比主题和 Windows 专用图标。
- 同一用户下，现有 NSIS 安装可直接运行新版安装程序原地升级。Windows 发版标签使用 `windows-v*`，本地运行 `build-windows.bat` 生成安装版、便携版和 `SHA256SUMS.txt`。

### v1.6.5（Windows）

- Markdown 流程图使用 ELK 布局，修复图表被代码块深色背景包裹的问题。
- 可在「设置 → 流程图样式」切换精致与原始样式。详见 [1.6.5 发布说明](doc/lightpage-1.6.5.md)。

### v1.6.3（2026-11-02，本地 Android 修复构建，尚未公开发布）

- 修复微信等外部应用将 Markdown 错标为压缩包时，打开文件进入 RAR 解压错误页的问题。
- 外部文件统一检查 ZIP / RAR 文件头；Markdown / HTML 扩展名优先于错误的 MIME 类型，带压缩后缀的可解码文本按文档打开，二进制无效包仍会报错。
- 持久化打开队列在消费时重新识别文件，兼容旧版本留下的错误类型；失败时保留队列原件供重试。
- 旧压缩包处理失败不再阻塞后续微信文件；失败项保留并支持单独重试，处理期间的新打开通知也不会丢失。
- Android `versionCode` 更新为 13；本地构建产物为 `mobile-app/release/android/LightPage_1.6.3_android.apk`。

### v1.6.2（2026-10-23）

- Windows 增加“双击文件打开方式”设置，默认在当前窗口打开，也可选择新窗口；设置即时生效，重启后保留。
- 多窗口下使用最近活动的阅读窗口接收文件，并按窗口隔离打开队列，避免文件被其他窗口接收。
- 保留文件菜单、快捷键和 Ctrl 点击文档链接等明确的新窗口操作。
- 设置页版本号与应用版本同步。Windows 与 Android 源码版本统一为 1.6.2，Android `versionCode` 为 12。

### v1.6.1（2026-09-30，Android 当前公开版本）

- Windows 支持同时打开多个阅读窗口。资源管理器再次打开文件时保留当前窗口，并新建窗口显示新文件。
- 命令面板 `Ctrl+Shift+O`、文件菜单、目录列表、首页本地文件的「新窗口」，以及按住 Ctrl 点击 Markdown 文档链接，都可以在新窗口打开。
- 修复资源管理器双击新建窗口后无法自动显示、任务栏也无法切换过去的问题。主窗口最小化时，新窗口不再被放到屏幕外。
- 当前窗口已打开文档时，拖入的文件会分别进入新窗口。
- Android `versionCode` 更新为 11。Windows 安装包仍未代码签名。

### v1.6.0（2026-09-26）

- Windows 阅读栏增加批注页签，高亮可选黄、绿、蓝三色，并用应用内输入替代系统提示框。
- `Ctrl+B` 添加书签，`Ctrl+Shift+H` 高亮选区，`Ctrl+Shift+B` 打开目录；桌面端可将批注摘要保存为 Markdown。
- Windows 可以导入 ZIP 文档包；RAR 会提示先转换为 ZIP。
- 首页支持本机全文搜索。文件库结果来自本地索引，Windows 固定目录结果合并已有的工作区索引，打开后跳到第一处命中。
- Android 发布包改为正式证书签名，`versionCode` 为 10。从调试签名版本升级需要先卸载。
- Windows 安装包仍未代码签名。

### v1.5.3（2026-09-20）

- Markdown 阅读视图支持视频播放，Windows 本地视频按需加载，滚动时不重新创建播放器。
- 修复目录跳转和标题锚点在重绘后漂移的问题。

### v1.5.2（2026-09-11）

- Markdown 阅读视图新增“复制富文本”，可将标题、列表、表格、代码、链接和图片直接粘贴到 Gmail、Word、Foxmail 等软件。
- 剪贴板同时提供 HTML 和纯文本格式，并清理搜索高亮、批注标记与阅读器控件。
- 大型 Markdown 会在复制前临时完成全部分块渲染，避免遗漏尚未进入视口的正文。
- Android 使用原生 HTML 剪贴板，Windows 使用 WebView2 富文本剪贴板并提供兼容兜底。
- Windows 当前文件在外部保存后会自动同步，原生文件事件失效时由时间戳轮询兜底；刷新会等待文件稳定并自动恢复偶发的瞬时渲染冲突，也可通过文件菜单“重新加载”或 `Ctrl+R` 手动刷新。

### v1.5.1（2026-08-04，上一公开版本）

- 修复 HTML `srcdoc` 页内锚点错误继承应用地址、点击后 iframe 变为空白的问题。
- 修复启用脚本隔离后，轻页生成的 HTML 目录无法定位章节的问题；目录通过受限消息桥在隔离文档内完成滚动。
- 严格沙盒只拦截真正的外部链接，不再把页内导航误判为外部链接。
- 连续数字编号参考文献保留源文件中的单换行，同时维持普通 Markdown 段落的软换行规则。
- Windows 与 Android 版本统一为 1.5.1，并同步发布 Windows 安装版、便携版和 Android 调试签名 APK。

### v1.5.0（2026-08-01，Windows 当前公开版本）

- 明确 Windows 继续采用单活动文档模式，不显示顶部标签，也不恢复后台标签或并排窗格。
- 保存窗口位置、尺寸和最大化状态，改善桌面端再次启动体验。
- 增加当前用户级 HTML“打开方式”的注册与撤销，并加入可选的 Windows 最近文档集成。
- 完善单实例文件唤起队列，确保外部连续打开按顺序进入应用。
- 将图片/PDF 导出纳入可取消的后台任务，降低重型导出对阅读界面的阻塞。
- 改进 Mermaid 懒加载与 WebView2 兜底绘制；新增双击全屏查看、50%–500% 缩放、拖拽平移和适应窗口。
- 强化 Markdown 分块边界，保证分块重新拼接后与原文逐字节一致。
- 修复发布 Gate：兼容 npm 10 锁文件、Linux 测试排除规则、CI 性能计时抖动和 Gradle Wrapper 路径，双平台质量检查全部通过。

### v1.4.0（2026-08-01，Windows 内部里程碑）

> 此版本是进入 v1.5.0 的开发里程碑，没有单独创建 GitHub Release。

- 桌面文件改用规范化路径生成稳定 ID，数据库只保存元数据、阅读状态和批注，正文继续引用本地路径。
- 阅读栏新增“章节 / 当前目录”双视图，并支持固定常用目录。
- 首页增加文件所在目录展示和资源管理器定位入口。
- 统一拖放路径规范化与去重；单文件模式仅打开第一个有效文档。
- 监听当前文件及相对资源变化，并以 200 ms 防抖刷新。
- 新增 `Ctrl+Shift+P` 命令面板和完整桌面快捷操作入口。
- 为 1 MB 以上 Markdown 增加安全边界扫描、Worker 分块解析和未变化章节复用。

### v1.3.0（2026-08-01，Android 历史源码版本）

> Android 原生工程版本为 1.3.0，但目前没有对应的公开 GitHub Release APK。

- 新增三套移动分享卡片模板、长文自动分页、页面删除、来源二维码和系统分享。
- 新增点击沉浸、右侧边缘目录、双击恢复排版和可选音量键翻页。
- 完成平板、横屏和折叠屏响应式适配，支持折叠铰链安全分栏。
- 完善流式 I/O 与缓存配额：解压缓存 LRU、分享缓存 100 MB / 24 小时、外部队列 300 MB，并在剩余空间低于 500 MB 时阻止大型解压。
- 增加缓存占用统计、主动清理和低存储降级入口。

### v1.2.0（2026-08-01，Android 内部里程碑）

> 此版本是 Android P0 功能里程碑，没有单独创建 GitHub Release。

- 数据仓储升级为 IndexedDB v3，将元数据、正文 Blob、阅读状态、批注、文档包和迁移状态分仓保存；启动时只加载元数据，正文按需读取。
- 建立多会话领域模型，Android 界面仍保持单活动阅读会话。
- 重构 Android 外部打开队列，覆盖冷启动、前台、后台和多文件分享，并支持持久化恢复、重试、丢弃与容量限制。
- 将 ZIP / RAR 导入升级为连续阅读文档包，支持原包持久化、SHA-256 去重、包内目录、上一篇/下一篇和安全删除。
- 新增 Markdown 高亮、批注、书签、重定位、失效标记、跳转和摘要导出。
- 引入基于 AST 顶层节点和 Worker RenderPlan 的渐进渲染，兼顾目录、搜索、批注锚点及 Mermaid 稳定性。

### v1.1.2（2026-07-28，Android / Windows 公开版本）

- 修复超宽 Mermaid 横向流程图超出正文并产生整页水平滚动条的问题。
- Mermaid SVG 改为自适应正文宽度，并增加单元测试和端到端回归测试。
- 修复 npm 锁文件内部依赖版本不一致导致 Windows 构建时 `npm ci` 失败的问题。
- 完成 Android APK、Windows x64 便携版和 NSIS 安装包构建验证。

### v1.1.1（2026-07-24，Android / Windows 公开版本）

- 强化 Windows 双击文件的启动队列时序、串行消费和瞬时读取重试，避免文档库恢复覆盖新打开文件。
- 修复 Android 脚本隔离 HTML 无法动态测量时的底部大块留白，使内容区铺满至底部导航。
- 为 Windows Mermaid 缩放查看器增加按钮及 `Ctrl+C` 复制 PNG 图像能力。
- 优化顶部工具栏背景透明度。
- 修复 Windows 下 Markdown 同目录图片不能正确显示的问题。

### v1.1.0（2026-07-22，首个公开 Release）

- 建立 Android 与 Windows 双平台公开发布基线。
- Windows 端引入 Tauri 2，并将桌面布局调整为左侧导航栏。
- 改进代码高亮、KaTeX 公式和 Mermaid 图表渲染。
- 修复 Markdown 章节提取：忽略围栏代码块和四空格缩进代码块中的伪标题，正确识别真实章节。
- 修复标题锚点生成与章节跳转，并增加对应回归测试。
- 补齐项目 README、下载说明、构建脚本和发布检查文档。

完整发布记录与校验值请查看 [GitHub Releases](https://github.com/ykath/FastViewer/releases)。更详细的实现说明见 [Android v1.2 / v1.3](doc/android-v1.2-v1.3-implementation.md) 和 [Windows v1.4 / v1.5](doc/windows-v1.4-v1.5-implementation.md)。

## 安装说明

### Android

下载 APK 后，在系统提示时允许当前应用安装未知来源应用。调试签名版本不能覆盖使用其他证书签名的旧版本；如遇签名冲突，请先备份应用数据，再卸载旧版本。

### Windows

- 支持 Windows 10 / 11 x64。
- 推荐安装 `windows-x64-setup.exe`；便携版需要系统已安装 WebView2 Runtime。
- 未签名构建可能触发 SmartScreen，运行前请核对下载来源和 Release 页面提供的 SHA-256。

## 本地开发

基础环境：Node.js、npm。Android 构建还需要 JDK 21 和 Android SDK；Windows 构建还需要 Rust stable、`x86_64-pc-windows-msvc` target、Microsoft Visual C++ x64 Build Tools 和 WebView2。

```bash
cd mobile-app
npm ci
npm run dev
```

常用质量检查：

```bash
cd mobile-app
npm run lint
npm run test
npm run build
npm run check:bundle
npm run test:e2e
npm run desktop:test
```

仓库根目录提供平台构建脚本：

```bat
build-apk.bat
build-windows.bat
```

- Android APK：`mobile-app/android/app/build/outputs/apk/`
- Windows 产物：`mobile-app/release/windows/`

## 技术栈

- React 19、TypeScript 6、Vite 8
- Capacitor 8（Android）
- Tauri 2、Rust（Windows）
- IndexedDB、Web Worker、Android 原生 Java
- Vitest、Testing Library、Playwright、Cargo Test

## 项目结构

```text
FastViewer/
├─ mobile-app/          前端、Android 与 Windows 应用源码
│  ├─ android/          Capacitor Android 原生工程
│  ├─ src-tauri/        Tauri / Rust Windows 工程
│  ├─ src/              跨平台 React 前端与领域层
│  └─ e2e/              Playwright 端到端测试
├─ doc/                 产品、帮助、隐私、实现与发布文档
├─ test/                测试资料
├─ build-apk.bat        Android 构建脚本
└─ build-windows.bat    Windows x64 构建脚本
```

更多说明请查看 [使用帮助](doc/user-help.md)、[隐私说明](doc/privacy.md) 和 [发布检查清单](doc/release-checklist.md)。

## 反馈

发现问题或希望增加功能，请通过 [GitHub Issues](https://github.com/ykath/FastViewer/issues) 提交反馈，并尽量附上系统版本、应用版本、文件类型和复现步骤。请勿上传包含隐私或机密内容的原始文档。
