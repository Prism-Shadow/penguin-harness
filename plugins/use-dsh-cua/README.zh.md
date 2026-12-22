# DSH 电脑操作

[English](https://github.com/Prism-Shadow/penguin-harness/blob/main/plugins/use-dsh-cua/README.md)

打开计算器，试着让 Agent 读出显示的数字。你可以继续打字。DSH 会读取应用的无障碍树，必要时截取指定窗口。遇到必须切到前台的应用，Agent 应停下并告诉你哪一步需要手动操作。

## 准备电脑

请在可信的个人电脑上使用，支持 macOS 14 及以上版本、原生 Windows 11 x64。Agent 操作的是运行 MCP 服务的电脑。在另一台电脑上用浏览器打开 Penguin，不会让 Agent 获得那台电脑的桌面权限。Linux 和 WSL 不支持此桌面驱动。

1. 安装 [DeepSeek Harness 和 dsh 命令](https://deepseek-harness.github.io/deepseek-harness/guide/computer-use-mcp)。打开新终端，确认 `dsh --version` 和 `node --version` 均能显示版本。请按 DSH 版本要求使用 Node.js 24 或更高版本。修改 PATH 后重启 Penguin。
2. 在 macOS 的「隐私与安全性」中为 **DSH Computer Use** 开启辅助功能和屏幕录制权限。操作期间请保持桌面解锁。
3. 在「插件」里把「DSH 电脑操作」安装到目标 Agent。新建对话，确认 `dsh_cua` 已连接。若沙箱阻止启动辅助程序，或原生驱动不可用，Agent 无法操作桌面。

## 授权应用

电脑会逐个询问是否允许访问应用。请核对应用名称，只允许你刚要求操作的应用。允许后，Agent 能在本次连接中读取、截取和操作该应用的窗口。浏览器或终端有敏感会话时，请勿授权。拒绝、超时或无法显示弹窗时均不授权。

插件使用独立的临时配置运行 `dsh --profile cua-mcp`，拒绝接管系统键鼠的请求。Agent 可以查阅 API、用 TypeScript 调用 DSH 桌面接口、重置程序。重置会清空变量和窗口句柄。断开 MCP 连接后，应用授权才会失效。原「电脑操作」插件继续使用自己的设置。
