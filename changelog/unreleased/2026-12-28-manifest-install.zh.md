# 按发布清单安装，离线重启

- **Date:** 2026-12-28
- **Type:** feature
- **Scope:** `plugin`, `server`, `core`, `platform`
- **PR:** [#2325](https://github.com/Prism-Shadow/penguin-harness/pull/2325)

[English](2026-12-28-manifest-install.md)

支持按发布清单安装应用。首次安装成功后，再用同一个 Home 启动服务，无需提供清单或连接包仓库。

## 细节

- 升级时只下载版本有变化的包。写入或激活失败时，回滚成功后继续使用原来的应用。
- 热更新插件时释放旧应用实例。候选应用启动失败时，停止它的会话清理定时器。
