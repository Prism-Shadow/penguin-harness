# Web 测试的用时降到原来的四分之一

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `web`, `ci`

[English](2026-12-23-web-tests-read-bundles.md)

在 GitHub 上运行全部 Web 测试，用时从约 2490 秒降到 540 秒。每个测试文件都在单独的进程里运行，此前几乎每个进程都要打开约 13000 个小文件，它们来自图标库、Base UI 和日历组件。现在这些内容从几个合并后的文件读取；在一个检出目录里第一次运行测试时，它们会生成到 `node_modules/.cache/web-test-packages`。换了包的版本，就会另外生成一份；用 mock 替换这些包的测试，照样得到 mock。
