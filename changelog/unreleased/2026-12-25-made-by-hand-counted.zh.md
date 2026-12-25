# 用一条命令检查界面里手写的部分

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[English](2026-12-25-made-by-hand-counted.md)

`node scripts/check-ui-rules.mjs` 除了检查界面规则，还会统计那些本该用组件库、却手写出来的部分：手写的方框、一次性的尺寸和颜色、伸进组件内部或强行覆盖的 class、从外面改动的组件自身尺寸、从外面给组件加的边框，以及组件库里已有同类的自制组件。每个目录的每一类都有一个上限，只能减少，不能增加。

## 细节

- 检查从 git 里的全部文件开始，并在最后列出没有读取的文件、原因和数量。指南和文档页里的代码、写在脚本字符串里的 HTML 页面、浏览器扩展和组件库自己的站点也都会读取。
- `node scripts/check-ui-rules.mjs <文件>` 只检查给出的文件，几秒就有结果：列出每一处手写的位置和应该使用的组件；如果比分支开始时多，就会失败。
- 手动调高 `hand-limits.json` 或 `old-library-limits.json` 里的数字，或在 `baseline.json` 里新增条目，也会失败，除非提交说明里有一行 `Limits: <原因>`。检查会把每一处调高和它的原因列出来。
- `node scripts/scan-kit-use.mjs` 按类别和文件列出所有位置，并给出由组件库绘制的元素所占的比例。
- 必须保留的地方，在上一行写明原因：`ui-allow hand-size: the measured height of the row`。
- 如果文件的字符串里有很长的文本，“原始错误信息”这条规则以前要运行几分钟，现在不到一秒。
