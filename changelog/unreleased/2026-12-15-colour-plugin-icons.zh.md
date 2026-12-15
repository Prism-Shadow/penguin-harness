# 插件可另带全彩图标，应用中心的中文名称只在词与词之间折行

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `ui`, `skills`
- **PR:** [#2254](https://github.com/Prism-Shadow/penguin-harness/pull/2254)

[English](2026-12-15-colour-plugin-icons.md)

Workbench 的应用中心声明在 `icon` 之外可另写 `colorIcon`（`"colorIcon": "ui/icon.svg"`），插件卡片也可在自身的 `icon` 之外另写一个。它是包内的一个文件，规则与 `icon` 相同：SVG、PNG、JPEG、WebP、GIF 或 AVIF，不超过 256 KB，按字节识别格式，SVG 须通过同一份拒绝清单。单色 SVG 不能用作全彩图标：它是标记，应写在 `icon` 里。`icon` 的含义不变，仍是单色标记。

应用中心的图块与侧边栏的圆形标记把全彩图标铺满整个形状，圆角由形状裁出，阴影与其他图块相同，顶部高光也一样。分组预览、Agent 的 Workbench 行，以及插件市场的图块、详情页和安装、卸载对话框同样这样画；市场卡片的封面把它画在不着色的底上。停靠栏、悬浮启动器、`+` 菜单和启动页仍以裸字形画单色标记，插件安装的 Skill 与 Hook 包也仍用单色标记。我们自己绘制的图标依旧优先于两者。全彩图标加载失败时，改画彩色底板上的单色标记；没有标记则画默认应用图标。

列表以 `colorIcon`（`{ url, tint: false }`）给出它，分别由 `GET /api/projects/:p/agents/:a/workbenches/:id/app-center/color-icon?rev=…` 与 `GET /api/plugins/:plugin/color-icon?rev=…` 提供，并像 `icon` 一样改由机器的代理访问。不合规的全彩图标只影响它自己：Workbench 保留快捷方式、改画 `icon`，加载提示写明如何修复；卡片上的则被丢弃并给出一条警告。不认识该字段的旧版服务器会忽略它，照常画 `icon`。

应用中心图块的名称（分组内与停靠栏启动页上的图块同样如此）中，中文在空格或标点处折行，不会把一个词拆到两行。一个短语（两个空格之间的文字）量得比图块的一行宽时，在其中两个词之间折行，词界取自平台的分词器（`Intl.Segmenter`）：被它逐字切开的字保持在一起，落单的一个字在段末并入前一个词、在别处并入后一个词。放得下的短语不加这种断点，所以由两个短语组成的名称仍在两者之间的空格处折行。只有单个词一行放不下时才在词中折断。拉丁文名称照旧在空格处折行。

`penguin-plugin` Skill 补充了 `colorIcon` 与单色标记的用途，并删去了「没有图标的图块显示彩色首字母」这条过时说明。
