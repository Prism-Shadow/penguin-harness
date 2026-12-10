# 服务端 dispose 后不再写入 `$PENGUIN_HOME/docs`

- **Date:** 2026-12-10
- **Type:** fix
- **Scope:** `server`, `library/docs`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-10-docs-sync-stops-on-dispose.md)

后台的 `$PENGUIN_HOME/docs` 同步现在在写入每个文件之前检查启动它的那一代 App 是否已被 dispose，若是则就此停止。中途停止的同步不会写入有效的受管文件标记（标记缺失或被标为 degraded），因此下一次同步会重新写入整棵目录树。`docsSyncSettled(root)` 在某个数据根的文档同步既无运行也无排队时 resolve：服务端关闭时会先等待它（上限一秒）再释放数据根，服务端测试辅助函数在删除或统计测试数据根之前也会等待它。此前，服务端 dispose 之后同步仍在继续写入，只要构建了文档包（docs bundle），就会让五个服务端测试失败，v0.2.22 的 npm 发布任务即是如此。
