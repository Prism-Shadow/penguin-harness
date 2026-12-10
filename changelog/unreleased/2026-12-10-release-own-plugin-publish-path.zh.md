# 发布流程将自带版本号插件的 tarball 按文件发布

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `release`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-10-release-own-plugin-publish-path.md)

发布任务 **Publish the own-version plugins to npm** 现在以 `./plugin-artifacts/<name>.tgz` 的形式把每个 tarball 交给 `npm publish`。缺少开头的 `./` 时，npm 会把该路径当作 GitHub 的 `owner/repo` 简写并尝试克隆，因此该任务第一次需要真正发布而非跳过的版本，即 v0.2.22 中的 `@penguinharness/computer-use@0.1.4`，发布失败。已发布的 tag 可通过手动触发工作流重新发布：`gh workflow run release.yml --ref main -f tag=v<版本号>`。
