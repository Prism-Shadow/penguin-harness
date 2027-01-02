# PenguinHarness 品牌素材

[English](README.md)

PenguinHarness 官方标志文件。标志有两种形式：组合标志与 [penguin.ooo](https://penguin.ooo/) 页头一致，图标在左，名称在右；完整标志的图标更大，右侧依次是名称、一条细线和标语 “Open RSI Harness for Everyone”。

（同目录下的 `readme/` 存放仓库 README 使用的生成图片，见 [CONTRIBUTING](../.github/CONTRIBUTING.zh.md)。）

## 标志

### 浅色背景

| 预览 | 用途 | 文件 |
| --- | --- | --- |
| <img src="previews/light/penguinharness-logo-full-on-light.png" alt="浅色背景上的 PenguinHarness 完整标志" height="72" /> | 完整标志，带标语 | [SVG](logo/penguinharness-logo-full-on-light.svg) · PNG 宽 [600](logo/penguinharness-logo-full-on-light-600w.png) / [1200](logo/penguinharness-logo-full-on-light-1200w.png) / [2400](logo/penguinharness-logo-full-on-light-2400w.png) px |
| <img src="previews/light/penguinharness-logo-on-light.png" alt="浅色背景上的 PenguinHarness 标志" height="48" /> | 组合标志（默认） | [SVG](logo/penguinharness-logo-on-light.svg) · PNG 宽 [600](logo/penguinharness-logo-on-light-600w.png) / [1200](logo/penguinharness-logo-on-light-1200w.png) / [2400](logo/penguinharness-logo-on-light-2400w.png) px |
| <img src="previews/light/penguinharness-icon-on-light.png" alt="浅色背景上的 PenguinHarness 图标" height="56" /> | 图标，透明背景 | [SVG](logo/penguinharness-icon-on-light.svg) · PNG [256](logo/penguinharness-icon-on-light-256.png) / [512](logo/penguinharness-icon-on-light-512.png) / [1024](logo/penguinharness-icon-on-light-1024.png) px |

### 深色背景

| 预览 | 用途 | 文件 |
| --- | --- | --- |
| <img src="previews/dark/penguinharness-logo-full-on-dark.png" alt="深色背景上的 PenguinHarness 完整标志" height="72" /> | 完整标志，带标语 | [SVG](logo/penguinharness-logo-full-on-dark.svg) · PNG 宽 [600](logo/penguinharness-logo-full-on-dark-600w.png) / [1200](logo/penguinharness-logo-full-on-dark-1200w.png) / [2400](logo/penguinharness-logo-full-on-dark-2400w.png) px |
| <img src="previews/dark/penguinharness-logo-on-dark.png" alt="深色背景上的 PenguinHarness 标志" height="48" /> | 组合标志（默认） | [SVG](logo/penguinharness-logo-on-dark.svg) · PNG 宽 [600](logo/penguinharness-logo-on-dark-600w.png) / [1200](logo/penguinharness-logo-on-dark-1200w.png) / [2400](logo/penguinharness-logo-on-dark-2400w.png) px |
| <img src="previews/dark/penguinharness-icon.png" alt="深色背景上的 PenguinHarness 图标" height="56" /> | 图标，带白色底板（即应用图标） | [SVG](logo/penguinharness-icon.svg) · PNG [256](logo/penguinharness-icon-256.png) / [512](logo/penguinharness-icon-512.png) / [1024](logo/penguinharness-icon-1024.png) px |

浅色背景上的图标不带底板，直接透出背景；深色背景上的图标保留白色圆角底板，企鹅的深色身体需要它衬托，这个带底板的文件也就是应用图标。所有 PNG 均为透明背景，透明像素下存有边缘颜色，因此不按预乘 Alpha 缩放或导出的工具也不会出现深色毛边。

## 使用

- 介绍 PenguinHarness 且空间充足的位置用**完整标志**，如 README、标题页和海报；页头和小尺寸位置用**组合标志**；头像、应用图块、favicon 等方形或小尺寸位置用**图标**。
- **图标颜色永远不变。** 所有文件中企鹅与弧线都保持原有颜色；唯一的差别是白色底板（浅色背景版不带）、文字颜色（浅色背景用海军蓝，深色背景用近白色）和完整标志的细线颜色。
- 介质支持时一律用 **SVG**，否则用 PNG。SVG 不依赖字体：文字均已转为轮廓路径。
- **留白：** 标志或图标四周至少留出图标高度的四分之一。
- **最小尺寸：** 完整标志在屏幕上不低于 64 px 高，印刷不低于 16 mm 高，再小则标语难以辨认；组合标志不低于 20 px 高（约 113 px 宽）或 5 mm 高；图标不低于 16 px。

## 颜色

| 颜色 | 色值 | 位置 |
| --- | --- | --- |
| 企鹅海军蓝 | `#0b2963` | 浅色背景上的文字；弧线渐变的深色端 |
| 企鹅蓝 | `#015dfc` | 弧线，及其渐变的终点色；浅色背景上完整标志的细线 |
| 企鹅墨 | `#111b2a` → `#091423` | 企鹅身体（渐变） |
| 底板 | `#fefefe` | 图标的圆角底板，用于深色背景版与应用图标 |
| 深色背景上的文字 | `#f0f0f0` | 深色背景上的文字 |
| 深色背景上的细线 | `#5b94fd` | 深色背景上完整标志的细线，即调亮的企鹅蓝 |

## 应当与不应当

- 应当原样使用文件，并等比例缩放。
- 不应改动图标颜色，也不应对图标着色、反色或压成单色；不要把名称改成黑色或灰色（浅色背景上名称为企鹅海军蓝）。不应拉伸或压扁、调整各部分的位置或大小比例、用其他字体重打文字、改动或翻译标语，也不应添加阴影、描边、外发光等效果。
- 不应把标志放在杂乱的照片或会淹没文字的背景上；应放在干净的区域，或只用图标。

## 字体

两种字体均以 SIL Open Font License 1.1 授权（[Aleo](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/aleo/OFL.txt)、[Roboto](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/roboto/OFL.txt)），该许可允许在标志等作品中把字形转为轮廓。

**名称**使用 Aleo Project Authors 的 **Aleo Regular**，并把每侧 0.0128 em、圆角连接的描边合并进轮廓。描边增加了字母的粗细，也让衬线的转角变圆。网站页头用同一套轮廓显示名称，形式是一个很小的网页字体。

- 组合标志中，名称字号为图标高度的 16/28，两者间距为 8/28，字距为 +0.02 em，即网站页头的比例（图标 28 px、间距 8 px、名称 16 px）。
- 完整标志中，图标的高度是名称大写字母的 2.7 倍（深色背景上以底板计），字距为 +0.025 em。细线与名称严格等宽；其下的标语与名称左端对齐，字号为名称大写字母高度的一半，字距为 +0.04 em。仓库 README 使用带底板的副本（`readme/logo-light.svg`、`readme/logo-dark.svg`），底板取 GitHub 页面的颜色，读者的系统与页面主题不一致时文字仍然清晰。

完整标志的**标语**使用 Roboto Project Authors 的 **Roboto Medium**（字重 500）。

两者均以可变字体发布；本素材包使用的静态实例取自 google/fonts 仓库提交 `a926665019d3f7f25c8b1212cecbfa871e70de82`：

| | 来源 | 来源文件 sha256 | 所用字体 sha256 |
| --- | --- | --- | --- |
| 名称 | [`ofl/aleo/Aleo[wght].ttf`](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/aleo/Aleo%5Bwght%5D.ttf) | `62b6cb49b7b087b341f0307ea3bc871a9690d8947691206ab025d149b8f6ed6f` | `AleoBrand.ttf`：`5aec55891f238f20c0545bf44574726a0cf6e24950cd776c0485a320ac8aa673` |
| 标语 | [`ofl/roboto/Roboto[wdth,wght].ttf`](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf) | `d7598e12c5dbef095ff8272cfc55da0250bd07fbdecbac8a530b9b277872a134` | `Roboto-Medium.ttf`：`814369083a2efe235c31c172692ce9605d3679501c9b0f9e4d07426dbc23290d` |

名称的字体由 [`packages/ui/scripts/build-aleo-brand.py`](../packages/ui/scripts/build-aleo-brand.py) 生成，标语的字体由 fontTools 4.69.1 生成。时间戳取自上述提交的日期，因此每个字节都可复现。

## 重新生成

[`scripts/build.mjs`](scripts/build.mjs) 以产品图标（`packages/landing/public/penguin-logo.svg`）和上述两种字体为输入，用仓库开发依赖中已有的 Playwright Chromium 重新生成 `logo/` 与 `previews/` 下的全部文件。先安装 [uv](https://docs.astral.sh/uv/)，再在仓库根目录执行：

```sh
mkdir -p /tmp/logo && cd /tmp/logo
curl -fL -o "Aleo[wght].ttf" "https://raw.githubusercontent.com/google/fonts/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/aleo/Aleo%5Bwght%5D.ttf"
curl -fL -o "Roboto[wdth,wght].ttf" "https://raw.githubusercontent.com/google/fonts/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf"
SOURCE_DATE_EPOCH=1777024232 uvx --from fonttools==4.69.1 fonttools varLib.instancer "Roboto[wdth,wght].ttf" wght=500 wdth=100 --update-name-table -o Roboto-Medium.ttf
cd -
uv run packages/ui/scripts/build-aleo-brand.py "/tmp/logo/Aleo[wght].ttf" --check --ttf /tmp/logo/AleoBrand.ttf
pnpm install
pnpm --filter @prismshadow/penguin-web exec playwright install chromium
node assets/scripts/build.mjs --name-font /tmp/logo/AleoBrand.ttf --line-font /tmp/logo/Roboto-Medium.ttf
```
