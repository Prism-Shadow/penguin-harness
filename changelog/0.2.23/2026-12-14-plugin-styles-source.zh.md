# Web App：只在插件 Web 半里用到的类名进入样式表

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `task-manager`, `storage`, `browser-automation`
- **PR:** [#2191](https://github.com/Prism-Shadow/penguin-harness/pull/2191)

[English](2026-12-14-plugin-styles-source.md)

Web App 的样式表让 Tailwind 扫描 `plugins/*/src/web`。带通配符的模式按文件路径匹配，这一行因此匹配不到任何文件、什么也没扫：只写在插件 Web 半里的工具类从未进入构建出的 CSS，对应元素渲染时缺了这些样式。该行现在与各领域包那一行一样写成文件模式（`plugins/*/src/web/**/*.{ts,tsx}`），构建出的样式表多出 15 个类：

- **任务管理器**：Token、CPU 与内存三列在较宽屏幕上按设计加宽；焦点落在行内时，行的打开按钮同样显示；进程列表的折叠箭头与行状态图标之间保留间距。
- **存储空间**（设置 › 存储空间）：按 Project 细分的各行按三列网格排布（名称、条形、大小）；文件夹大小保持固定宽度；首次测量的占位框保持最小高度；「管理对话」的两个筛选框在较宽屏幕上保持固定宽度。
- **浏览器**（桌面端）：起始页在宽面板里把站点排成六列，并画出图标底板；地址栏在浅色主题下获得焦点时边框加深（深色主题此前已如此），建议列表有最大高度；「连接你的 Chrome」中各步骤的序号为弱化色。

新增测试 `packages/web/test/stylesheet-sources.test.ts`：用 Tailwind 编译样式表，任何一行 `@source` 扫不到文件，或共享 UI 包、插件 Web 半、领域 Web 半中有文件未被扫描，都会失败。
