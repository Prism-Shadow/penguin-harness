# RFC 页面计算版本、更新时间与相关 PR

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `landing`, `ci`, `tooling`, `skills`
- **PR:** [#1984](https://github.com/Prism-Shadow/penguin-harness/pull/1984)

[English](2026-11-29-rfc-computed-header.md)

RFC 文档不再手写 PR 与修订行；每个 RFC 页面多了一个由网站计算的头部：当前版本、更新时间与相关 PR。

## 文档

- 删去了 `rfcs/` 下每份文档的 `PRFC PR` 与 `Implementation PR` 条目、`Rev` / `修订` 行和来源标记（`Source` / `来源`、`Unmerged revision`），PRFC-0020 的合并状态行一并删去。正文与 `## Changes` 未改动。
- `rfcs/TEMPLATE.md`、`rfcs/README.md` 与 `.github/CONTRIBUTING.md` 把头部写为 `Feature Name`、`Start Date` 与可选的 `Related`，`## Invariants` 为可选，`## Changes` 为必需。

## 标签

- 只复用仓库已有的单个 `request-for-comments` 标签，不按 RFC 编号创建任何额外标签。
- 新增 `Label RFC PRs` 工作流：PR 修改 `rfcs/PRFC-NNNN-*.md` 时自动打上 `request-for-comments`。它以 `pull_request_target` 从基分支运行，既不创建新标签，也不移除标签。
- `label-rfc-prs.mjs` 为缺少 `request-for-comments` 的历史 RFC PR 补标签，并刷新离线快照。

## RFC 页面

- PR 状态快照补充记录每个 `request-for-comments` PR 的 `createdAt`、`mergedAt` 与 `closedAt` 时间戳，同时沿用原有的增量缓存策略（已合并 PR 不可变、不重复查询；open/draft PR 每 24 小时最多刷新一次）。
- RFC 页面显示**当前版本**（`## Changes` 下最高的 `### vX.Y.Z`）、**更新时间**（修改该文档的 `request-for-comments` PR 最近一次开启或合并到 `main` 的日期；关闭的 PR 不计）与**相关 PR**。
- `rfcs/` 下的文档一律视为已落地，RFC 路由不再查找来源标记。带同一主版本的多个 PR 中，最先的那个是条目的主 PR。
- Pages 构建把令牌交给 `gh`，RFC 页面读取最新的 PR 数据；改动 `rfcs/` 的推送会重新部署网站。

## 检查与 Skills

- 在 `.agents/skills/` 安装了 [`artspec-rfcs`](../../.agents/skills/artspec-rfcs/SKILL.md) 与 [`artspec-changelog`](../../.agents/skills/artspec-changelog/SKILL.md) 两个 Skill，并同步更新 `penguin-harness-dev`、`.github/CONTRIBUTING.zh.md`、`.github/PULL_REQUEST_TEMPLATE.md`、`rfcs/README.zh.md` 与 `changelog/README.zh.md` 引导使用。
- `Check RFCs` 与 `Label RFC PRs` 切换至由根目录 `artspec.config.json` 驱动的 [ArtificialSpectrum（`artspec`）](https://github.com/Prism-Shadow/artspec) 可复用工作流：校验命名与中英配对、必需章节、单 PR 至多新增一个 SemVer `## Changes`、`## Invariants` 格式、禁止手写头部元数据与新增代码永久链接，以及 PR 描述中勾选的 `artspec-rfcs` 确认框。
- 落地页 RFC 页面将 `Feature Name` 与 `Start Date` 收入 `<RfcDocMeta>` 头部卡片、展示 **最新 PR**，并将 `## Changes` 渲染为关联 PR 的版本时间轴。
