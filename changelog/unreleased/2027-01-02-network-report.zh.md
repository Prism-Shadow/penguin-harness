# 新增网络验证报告

- **Date:** 2027-01-02
- **Type:** docs
- **Scope:** `docs`, `scripts`
- **PR:** [#2635](https://github.com/Prism-Shadow/penguin-harness/pull/2635)

[English](2027-01-02-network-report.md)

文档新增[网络验证报告](https://penguin.ooo/docs/network-report/)一页，逐项列出 PenguinHarness 建立的每个网络连接：发生的时机、发往哪里、发送什么内容，以及如何关闭。依据是代码，以及对 0.2.23 版发出的全部数据的记录。

## 细节

- `scripts/network-report/run.sh` 可在 Linux 上对发布包重复这项测量，不需要 root 权限。它让发布版运行在独立的网络里，解密并保存其发出的全部数据，再从中搜索预先埋下的标记。每次运行都先预埋一次泄漏，确认记录程序能找到这些标记。
- 模型是同一台机器上的替身服务，因此不需要 API key。
- 通过选项还可以用 Chromium 打开 Web App、测量桌面应用，或者关闭更新检查、插件市场文档和插件索引后再测。
