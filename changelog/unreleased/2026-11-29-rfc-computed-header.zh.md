# RFC 页面计算版本、更新时间与相关 PR

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `landing`, `ci`, `tooling`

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

## 检查

- `Check RFCs` 运行 `scripts/check-rfcs.mjs`：文件名与中英成对、必需小节、SemVer 的 `## Changes` 版本且中英一致、存在时 `## Invariants` 条目格式正确、头部没有手写行，以及已落地文档正文改动时版本提升。只改头部不需要新版本。
