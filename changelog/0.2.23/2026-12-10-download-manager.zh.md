# 下载改为流式、可续传，进度统一显示在下载面板

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `web`, `ui`, `workspace`, `desktop`
- **PR:** [#2140](https://github.com/Prism-Shadow/penguin-harness/pull/2140)
- **Issue:** [#2106](https://github.com/Prism-Shadow/penguin-harness/issues/2106)

[English](2026-12-10-download-manager.md)

文件下载（`GET …/workspace-files/content?download=1`）改为从磁盘流式读出，不再把整个文件读进内存，下载不再受 50 MB 上限约束；内联预览仍保留该上限。应答带 `Accept-Ranges: bytes`、弱 `ETag` 与 `Content-Length`。单个 `Range` 应答 `206` 并带 `Content-Range`；起点越过文件末尾时应答 `416`，错误码 `range_not_satisfiable`；其余 `Range` 一律返回整个文件。按字节寻址的应答不再压缩，因此 `.json` 下载的长度与 Range 都保持正确。经机器代理访问时同样成立。

Web App 中的所有下载都经同一个下载器：Files 面板的菜单与预览、只读文件浏览器、Trace 导出，以及工作台、Skill、Hook、记忆、主题与 Agent 归档的导出。同时最多进行三项，其余排队。下载面板逐项列出进度、速度与剩余时间，提供取消、重试、打开、在文件夹中显示（桌面应用）与从列表中移除，以及「清除已完成」。服务器拒绝的下载以状态码与原因留在列表中，不再弹出 toast。在 Chromium 内核浏览器中，文件经保存对话框边下载边写入磁盘；下载中断后，若文件未变（`ETag` 相同）则按 `Range` 续传，否则从头开始。其他浏览器在下载完成后保存。面板吸附在窗口右缘，位于所有页面与对话自身停靠栏的旁边，宽度可拖动调整并会保存；窗口宽度不足 1024px 时改为吸附在页面底部，最多约两行高，其余在面板内滚动，为上方的对话留出空间。面板常驻：换页与刷新后都保持打开，直到用户关闭；关闭不会停止任何下载，下一次下载会再次打开面板，并把新的一项滚入视野，但不抢键盘焦点。浏览器端的列表保存在 `localStorage`（`penguin.downloads`）；页面刷新时仍在进行的下载会显示为「已中断」，可以重试。面板的开关状态（`penguin.downloads.panel`）与宽度（`penguin.downloads.width`）也保存在本地。退出登录会清空列表，并删除本地保存的副本与面板的开关状态。

桌面应用中，下载交由主进程完成：文件流式写入「下载」文件夹（重名时追加 ` (1)`、` (2)` …），面板可打开文件或在文件管理器中显示。应用之外发起的下载链接（工作台或预览窗口中的链接）同样落在那里并出现在面板中。
