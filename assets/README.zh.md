# PenguinHarness 品牌素材

[English](README.md)

PenguinHarness 官方标志文件。组合标志与 [penguin.ooo](https://penguin.ooo/) 页头一致：图标在左，名称在右。

（同目录下的 `readme/` 存放仓库 README 使用的生成图片，见 [CONTRIBUTING](../.github/CONTRIBUTING.zh.md)。）

## 标志

### 浅色背景

| 预览 | 用途 | 文件 |
| --- | --- | --- |
| <img src="previews/light/penguinharness-logo-on-light.png" alt="浅色背景上的 PenguinHarness 标志" height="48" /> | 组合标志（默认） | [SVG](logo/penguinharness-logo-on-light.svg) · PNG 宽 [600](logo/penguinharness-logo-on-light-600w.png) / [1200](logo/penguinharness-logo-on-light-1200w.png) / [2400](logo/penguinharness-logo-on-light-2400w.png) px |
| <img src="previews/light/penguinharness-icon-on-light.png" alt="浅色背景上的 PenguinHarness 图标" height="56" /> | 图标，透明背景 | [SVG](logo/penguinharness-icon-on-light.svg) · PNG [256](logo/penguinharness-icon-on-light-256.png) / [512](logo/penguinharness-icon-on-light-512.png) / [1024](logo/penguinharness-icon-on-light-1024.png) px |

### 深色背景

| 预览 | 用途 | 文件 |
| --- | --- | --- |
| <img src="previews/dark/penguinharness-logo-on-dark.png" alt="深色背景上的 PenguinHarness 标志" height="48" /> | 组合标志（默认） | [SVG](logo/penguinharness-logo-on-dark.svg) · PNG 宽 [600](logo/penguinharness-logo-on-dark-600w.png) / [1200](logo/penguinharness-logo-on-dark-1200w.png) / [2400](logo/penguinharness-logo-on-dark-2400w.png) px |
| <img src="previews/dark/penguinharness-icon.png" alt="深色背景上的 PenguinHarness 图标" height="56" /> | 图标，带白色底板（即应用图标） | [SVG](logo/penguinharness-icon.svg) · PNG [256](logo/penguinharness-icon-256.png) / [512](logo/penguinharness-icon-512.png) / [1024](logo/penguinharness-icon-1024.png) px |

浅色背景上的图标不带底板，直接透出背景；深色背景上的图标保留白色圆角底板，企鹅的深色身体需要它衬托，这个带底板的文件也就是应用图标。所有 PNG 均为透明背景，透明像素下存有边缘颜色，因此不按预乘 Alpha 缩放或导出的工具也不会出现深色毛边。

## 使用

- 有空间放下名称时用**组合标志**；头像、应用图块、favicon 等方形或小尺寸位置用**图标**。
- **图标颜色永远不变。** 所有文件中企鹅与弧线都保持原有颜色；唯一的差别是白色底板（浅色背景版不带）和名称颜色（浅色背景用海军蓝，深色背景用近白色）。
- 介质支持时一律用 **SVG**，否则用 PNG。SVG 中没有文字、不依赖字体：名称已转为轮廓路径。
- **留白：** 组合标志或图标四周至少留出图标高度的四分之一。
- **最小尺寸：** 组合标志在屏幕上不低于 20 px 高（约 112 px 宽），印刷不低于 5 mm 高；图标不低于 16 px。

## 颜色

| 颜色 | 色值 | 位置 |
| --- | --- | --- |
| 企鹅海军蓝 | `#0b2963` | `logo-on-light` 中的名称；弧线渐变的深色端 |
| 企鹅蓝 | `#015dfc` | 弧线，及其渐变的终点色 |
| 企鹅墨 | `#111b2a` → `#091423` | 企鹅身体（渐变） |
| 底板 | `#fefefe` | 图标的圆角底板，用于深色背景版与应用图标 |
| 深色背景上的名称 | `#f0f0f0` | `logo-on-dark` 中的名称 |

## 应当与不应当

- 应当原样使用文件，并等比例缩放。
- 不应改动图标颜色，也不应对图标着色、反色或压成单色；不要把名称改成黑色或灰色（浅色背景上名称为企鹅海军蓝）。不应拉伸或压扁、调整图标与名称的位置或大小比例、用其他字体重打名称，也不应添加阴影、描边、外发光等效果。
- 不应把标志放在杂乱的照片或会淹没名称的背景上；应放在干净的区域，或只用图标。

## 字体

名称使用 **Sora SemiBold**（字重 600，版本 2.000），作者 Sora Project Authors，以 [SIL Open Font License 1.1](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/OFL.txt) 授权，该许可允许在标志等作品中把字形转为轮廓。字距为 −0.02 em；名称字号为图标高度的 15/28，两者间距为 8/28，即网站页头的比例（图标 28 px、间距 8 px、名称 15 px）。

Sora 以可变字体发布；本素材包使用其字重 600 的静态实例：

- **来源：** google/fonts 仓库提交 `a926665019d3f7f25c8b1212cecbfa871e70de82` 中的 [`ofl/sora/Sora[wght].ttf`](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/Sora%5Bwght%5D.ttf)，sha256 为 `84ff7096ae3ec6c8be47d906d1a0ba4de7f2ce78c615275c77301964a316e16c`。
- **实例化：** 用 fontTools 4.69.1 执行 `SOURCE_DATE_EPOCH=1777024232 fonttools varLib.instancer "Sora[wght].ttf" wght=600 --update-name-table -o Sora-SemiBold.ttf`。该时间戳取自上述提交的日期，因此文件的时间戳乃至每个字节都可复现。
- **结果：** `Sora-SemiBold.ttf`，sha256 为 `6db0c33e51bf3d1e8281fcf44bdff3d449aa36e1047cdf8fdc1e66d07ac04462`。

## 重新生成

[`scripts/build.mjs`](scripts/build.mjs) 以产品图标（`packages/landing/public/penguin-logo.svg`）和上述 Sora SemiBold 实例为输入，用仓库开发依赖中已有的 Playwright Chromium 重新生成 `logo/` 与 `previews/` 下的全部文件：

```sh
python3 -m venv /tmp/sora && /tmp/sora/bin/pip install fonttools==4.69.1
curl -fL -o "/tmp/sora/Sora[wght].ttf" "https://raw.githubusercontent.com/google/fonts/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/Sora%5Bwght%5D.ttf"
SOURCE_DATE_EPOCH=1777024232 /tmp/sora/bin/fonttools varLib.instancer "/tmp/sora/Sora[wght].ttf" wght=600 --update-name-table -o /tmp/sora/Sora-SemiBold.ttf
pnpm install
pnpm --filter @prismshadow/penguin-web exec playwright install chromium
node assets/scripts/build.mjs --font /tmp/sora/Sora-SemiBold.ttf
```
