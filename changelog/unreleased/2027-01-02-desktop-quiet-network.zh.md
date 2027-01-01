# 桌面应用只连接你预期中的服务器

- **Date:** 2027-01-02
- **Type:** feature
- **Scope:** `desktop`, `web`, `server`
- **PR:** [#2633](https://github.com/Prism-Shadow/penguin-harness/pull/2633)

[English](2027-01-02-desktop-quiet-network.md)

桌面应用改从项目自己的发布服务器下载拼写检查词典，不再访问 Google；检查更新时不再发送能区分各个安装的标识；并新增自动检查更新的开关。

## 拼写检查

- 在 Windows 和 Linux 上，应用从发布版所在的存储桶下载系统语言对应的词典。应用的每个会话都是如此，包括内置浏览器。macOS 使用系统自带的拼写检查，不下载任何文件。
- 服务器上没有某种语言的词典时，该语言没有拼写检查，也不会转而访问 Google。磁盘上已有的词典会保留并继续使用。
- 工作流「Publish spell-check dictionaries」从当前使用的 Electron 发布版中取得词典，与 lockfile 和 Chromium 源码核对后，连同许可证文本和源文件一起发布。发布工作流会在当前 Electron 的词典缺失时给出警告。

## 检查更新

- 所有安装在 `x-user-staging-id` 中都发送同一个值，元数据、安装包及其重定向均如此。旧版本留在 `.updaterId` 里的随机标识，会在下次启动时换成这个值。
- 「设置 → 通用」新增**自动检查更新**，只出现在应用自己的窗口里，默认开启。关闭后，应用不再为更新联网，直到你自己检查。
- `PENGUIN_UPDATE_CHECK=off` 对桌面应用同样有效，此时开关显示为关闭且不能改动。此前这个变量只作用于服务器。
- 应用在第一次检查时才选择下载来源，即窗口显示约 20 秒之后，而不是窗口一显示就选。
- 应用自己的窗口不再让服务器也查询一次新版本。用浏览器登录服务器时仍会查询。
- `PUT /api/desktop/update/auto-check` 把开关转发给应用，更新器状态新增 `autoCheck`。
