# 构建应用的安装镜像只需原来三分之二的计算量

- **Date:** 2026-12-30
- **Type:** process
- **Scope:** `scripts`, `library`
- **PR:** [#2594](https://github.com/Prism-Shadow/penguin-harness/pull/2594)

[English](2026-12-30-image-without-declarations.md)

每次打包桌面应用、每次推送，都要为安装镜像把各个库重新构建一遍。现在这一步不再生成类型声明（镜像里没有任何内容会读取它们），接口表也只写一次，不再写两次。在一台繁忙的 Mac 上，构建镜像的处理器时间从 664 秒降到 442 秒，镜像内容不变。

## 细节

- `PENGUIN_BUILD_JS_ONLY=1` 现在也会跳过各个库的类型声明，CI 的测试任务和开发服务器的首次构建因此更省时。此前完整构建留下的声明会保留。
- 内置插件改为在一次 pnpm 调用中构建，多个同时进行。
