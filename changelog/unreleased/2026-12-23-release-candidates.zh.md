# 候选版（RC）

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** release workflow, OSS mirror, core, CLI, server, desktop, web, docs
- **PR:** [#2414](https://github.com/Prism-Shadow/penguin-harness/pull/2414)

[English](2026-12-23-release-candidates.md)

一个版本可以在正式发布前先公开测试，标签形如 `v0.3.0-rc.1`。

## 安装与退出候选版

- 只有自己安装候选版的人才会用上它：从 GitHub 预发布页下载，运行 `penguin update --release v0.3.0-rc.1`，或从 npm 按版本号安装。没有任何设置项。
- 正在使用候选版的人，会在 CLI、Web App 和桌面应用中先收到后续候选版，再收到正式版。装上正式版之后，只会收到正式版。
- 正在使用正式版的人不会收到候选版。已安装版本查询更新的位置（GitHub 的最新 Release、镜像的 `latest.json`、npm 的 `latest`）只随正式版移动。
- 步骤和数据目录的注意事项见[试用候选版](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/docs/content/updates.zh.md#试用候选版)。

## 发布候选版

- 发布工作流只接受 `vX.Y.Z` 与 `vX.Y.Z-rc.N`，其他标签在构建之前就会被拒绝。
- 候选版会成为正文由工作流生成的 GitHub 预发布版，npm 包使用 dist-tag `rc`，资产照常进入镜像，镜像上新增的 `releases/rc.json` 指向最新的候选版。CLI 和桌面应用还会同时查询 GitHub，镜像落后或读不到时不会漏掉新版本。
- 所有文件上传完成之前，GitHub 预发布版一直是草稿：本仓库的 Release 发布之后不再接受文件。
- 带预发布后缀的版本绝不会成为 npm 的 `latest`：npm 任务直接从版本号判断，与标签的判定不一致时停止。
- 它的标签打在发布分支上，不会移动；失败的候选版改用下一个编号。正式发布之前，changelog 一直留在 `unreleased/`。

## npm 按安装顺序发布

正式版同样适用。

- 自带版本号的插件 Computer Use 先于 server 和 CLI 发布，因为两者都按精确版本依赖它。过去它在 GitHub Release 之后才发布，这段时间里新的 npm 安装会失败：0.2.22 之后持续了 3 小时 30 分钟。
- npm 能提供 server 之后才发布 CLI。npm 处理 server 需要 10 到 16 分钟，这段时间里 CLI 能查到但装不上。
- npm 上缺少所需的精确版本时，任务会在发布这些包之前停止。

## 构建 Docker 镜像

- 镜像改用 `scripts/ci-build.mjs` 按依赖顺序构建各个包，候选版的版本号需要这样做。改动镜像的 PR 会按候选版的版本号构建一次。

## 版本比较

- 所有地方都按 SemVer 排序：`0.3.0-rc.2` 在 `0.3.0-rc.10` 之前，两者都在 `0.3.0` 之前。过去后缀会被忽略，或被当成更高的版本。
