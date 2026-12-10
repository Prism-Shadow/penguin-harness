# 发布流程的 npm 任务在没有文档包的条件下运行测试

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `release`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-10-release-npm-suites-without-docs-bundle.md)

**Publish npm packages** 任务现在在运行 `scripts/release-npm.sh test` 期间把文档包（docs bundle）移开，发布前再放回原处；若服务端包因此丢失文档包，任务直接失败。这样测试的运行条件与 CI 的测试任务一致——后者构建时不生成文档包。文档包存在时，每个测试服务端都会启动后台的 `$PENGUIN_HOME/docs` 同步，且在 dispose 之后仍在写入，于是删除或统计自身数据根的五个服务端测试在 v0.2.22 的 npm 任务中每次都失败。手动触发时还可传入 `docker=false` 跳过 Docker 构建：镜像无法逐字节复现，重新构建已推送的版本会让该版本的镜像 tag 指向新的 digest。v0.2.22 的 npm 包通过对现有 tag 手动触发工作流发布：`gh workflow run release.yml --ref main -f tag=v0.2.22 -f docker=false`。
