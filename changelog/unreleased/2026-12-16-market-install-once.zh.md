# 一次「安装」就把市场应用装到 Agent 上，市场应用在下载前显示图标

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `core`, `server`, `web`
- **PR:** [#2273](https://github.com/Prism-Shadow/penguin-harness/pull/2273)

[English](2026-12-16-market-install-once.md)

在本服务端的 Agent 尚未读到时打开安装导引，不再只把插件装到服务端。此时位置一行写「加载中…」，「安装」暂不可按；读到 Agent 后，位置落到默认值（先通用 Agent，再当前 Agent），按一次「安装」即下载插件包、添加到该 Agent 并准备好它的应用。此前，在 Agent 读到之前打开的导引没有位置，按「安装」只把包装进插件库，行上仍是「安装」，应用要再装一次才能用。用户在列表中自己选定位置之前，位置一直跟随默认值。

市场在下载前就画出应用的标志。发布索引的条目可以像 `colorIcon` 一样，用 `iconIntegrity`（所发布 `icon.svg` 的 sha512）固定 `icon`；`iconTint: true` 表示该标志只用 `currentColor` 着色，列表据此把它着色画在应用的图块上，不必先取图；不是布尔值的 `iconTint` 被忽略。官方 nightly 索引除 `color-icon.svg` 外，也可以从项目的 Pages 站点读取各条目自己的 `icon.svg`。服务端像对全彩图标一样，核对字节后才提供它。
