# 不可变 Linux x64 发布包组装器

查看 [English](./2026-12-18-harness-release.md)。

- 新增 `scripts/pack-harness-release.mjs`，将已准备好的 Linux x64 程序目录组装为按内容寻址的 SHA-512 `.tgz` 数据块（`blob/v1/sha512:<KEY>`），并发布确定性、不可变的 `manifest.tsv`。
- 在打包数据块与发布 `manifest.tsv` 之前校验已固定的 `runtime.json` 数据块，将宿主、前端、声明的一方库插件、已安装插件及随包资源拆分为互不重叠的组件，并检查文件及隐式祖先目录的路径拼写冲突。
- 在归档时清除继承的 `TAR_OPTIONS` 并采用不可变排他写入，确保相同输入可确定性重放并拒绝冲突覆盖。
