# 浅色模式下的警告文字更清楚

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `library/plugin`, `library/organization`, `library/workspace`, `library/model`, `library/machine`

[English](2026-12-24-quiet-warning-words.md)

“请求失败，请稍后重试”这样的警告文字原来是白底橙字，很难看清。现在文字用安静的灰色，只有旁边的图标保留橙色。

## 细节

- 包括插件下载或安装失败、文件未保存或已被改动、频道里的“新消息”分隔线、等待批准的数量、机器的连接状态，以及没有检测出来的协议。
- 模型卡片上的速度也改成灰色，快慢由旁边的时钟和闪电图标表示。
- 工单面板的标题下面不再有线，滚动后才出现。
