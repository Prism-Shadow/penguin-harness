# 设计 RFC（PRFC）

这个目录是 PenguinHarness 的设计 RFC 面：一份文档记一个设计决定，文件名 `PRFC-NNNN-slug.md`。已落地的文档直接保存在本目录；尚未合入的 Open / Draft 草案随各自 PR 存在，并在站内索引里链向对应 GitHub PR。

[English](README.md)

## 本面的约定

本目录由 [ArtificialSpectrum（`artspec`）](https://github.com/Prism-Shadow/artspec) 统一管理。**撰写、修订或评审 RFC 时请务必使用内置的 [`artspec-rfcs`](../.agents/skills/artspec-rfcs/SKILL.md) Skill**，提交前可本地执行 `pnpm --filter @prismshadow/penguin-landing exec artspec check-rfcs --base origin/main` 校验。

1. **一份 RFC 与它对应的 impl 改动不放在同一个 PR 里**，两者可独立合并——实现无需等待 RFC 先合入，Open RFC 同样可作为实现参考。
2. **RFC 记录长期不变的设计，而非计划或源码快照**：不写实施计划、不整段照搬完整 `interface`，也不引用 GitHub 代码永久链接（`/blob/`、`/tree/`、`/commit/`）。
3. **RFC 一旦落地，应保持稳定**；合入前请确认设计是否真正 ready。
4. **单个 PR 在 `## Changes` 中最多新增一个 SemVer**：修改已落地 RFC 正文须提升 `### vX.Y.Z`，评审期间请原地修改该单一版本条目。
5. **在 PR 描述中勾选 `artspec-rfcs` 确认框**：CI 会校验 RFC PR 描述中的 `- [x] 已按照 artspec-rfcs 书写 RFC`（或对应英文勾选框）。

## 一份文档的形状

每份文档保留标题行（`# PRFC-NNNN …`）、元数据列表与正文；节名沿用 Rust RFC 模板（[TEMPLATE.md](TEMPLATE.md)）。每份 RFC 是一对——`PRFC-NNNN-slug.md` 英文与 `PRFC-NNNN-slug.zh.md` 中文，同一份设计的两语版本——两个文件顶部各有语言链接，可在两者之间切换；下面的索引链到英文文件。

- **头部只写不会变的事**：`Feature Name`、`Start Date`、`Category`（[taxonomy.json](taxonomy.json) 中的分组名或父级 RFC 如 `PRFC-0003`；未分类的 RFC 会被 CI 拒绝），以及可选的 `Related`（相关 RFC）。不写 PR 条目、不写 `Rev` 行、不写来源标记；CI 会拒绝它们。
- **`## Invariants` 可选**（[PRFC-0022](PRFC-0022-rfc-invariant.zh.md)）：没有必须一直成立的性质的文档省略这一节。
- **每份文档以 `## Changes` 收尾**：每次修订记为一个 SemVer `### vX.Y.Z` 标题，自 `v1.0.0` 起；中文版记录同样的版本。

## 网站计算的头部信息

RFC 页面在正文之上显示三项信息，都不写在文档里：

- **当前版本**——`## Changes` 下最高的 `### vX.Y.Z`。
- **相关 PR**——每个修改该文档、带 `request-for-comments`（新 RFC）或 `rfc-revision`（已有 RFC 修订）标签的 PR。工作流会自动按文件变更类型二选一打标，两者互斥，不会同时出现在同一个 PR 上。
- **更新时间**——这些 PR 中最近一次开启或合并到 `main` 的日期；关闭而未合并的 PR 不计。

修改文档正文要提升版本；只改头部不需要。

## 编号

运行 `pnpm --filter @prismshadow/penguin-landing exec artspec allocate-rfc` 获取已落地 RFC 与 **OPEN** 状态 `request-for-comments` PR 之外的第一个未使用 4 位编号（已关闭未合并的 PR 不占号）。如果两个 Open PR 撞号，**PR 号更小的一方胜出**；在另一方分支运行 `artspec allocate-rfc --fix` 即可自动重新编号。

