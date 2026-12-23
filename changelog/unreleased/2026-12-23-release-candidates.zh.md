# 候选版（RC）

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** release workflow, OSS mirror, core, CLI, server, desktop, web, docs
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-23-release-candidates.md)

一个版本可以在正式发布前先公开测试，标签形如 `v0.3.0-rc.1`。

## 安装与退出候选版

- 只有自己安装候选版的人才会用上它：从 GitHub 预发布页下载，运行 `penguin update --release v0.3.0-rc.1`，或从 npm 按版本号安装。没有任何设置项。
- 正在使用候选版的人，会在 CLI、Web App 和桌面应用中先收到后续候选版，再收到正式版。装上正式版之后，只会收到正式版。
- 正在使用正式版的人不会收到候选版。已安装版本查询更新的位置（GitHub 的最新 Release、镜像的 `latest.json`、npm 的 `latest`）只随正式版移动。
- 步骤和数据目录的注意事项见[试用候选版](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/updates.zh.md#试用候选版)。

## 发布候选版

- 发布工作流只接受 `vX.Y.Z` 与 `vX.Y.Z-rc.N`，其他标签在构建之前就会被拒绝。
- 候选版会成为正文由工作流生成的 GitHub 预发布版，npm 包使用 dist-tag `rc`，资产照常进入镜像，镜像上新增的 `rc.json` 指向最新的候选版。自带版本号的插件不从候选版发布。
- 它的标签打在发布分支上，不会移动；失败的候选版改用下一个编号。正式发布之前，changelog 一直留在 `unreleased/`。

## 版本比较

- 所有地方都按 SemVer 排序：`0.3.0-rc.2` 在 `0.3.0-rc.10` 之前，两者都在 `0.3.0` 之前。过去后缀会被忽略，或被当成更高的版本。
- 候选版的桌面构建把更新元数据命名为 `latest*.yml`，与正式版相同。
