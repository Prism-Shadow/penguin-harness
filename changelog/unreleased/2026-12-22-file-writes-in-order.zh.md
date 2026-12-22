# 写文件保持在一轮中的次序，不再丢失其他改动

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `docs`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-22-file-writes-in-order.md)

模型一次发起多个调用时，编辑会落在写在它前面的命令或编辑的结果之上，读取也会呈现写在它前面的编辑。除此之外，一轮中的调用仍并行执行。

## 细节

- `edit_file` 和 `write_file` 会等本轮中更早的、可能写任意文件的调用结束后再开始（`exec_command`、带输入的 `input_command`、权限为 `rw` 的 MCP 工具），也会等更早的、对同一路径的文件工具调用。`read_file` 等待更早的、对其路径的写入；命令、MCP 工具和子 Agent 等待所有更早的写文件调用。等待时间不计入工具的 `timeoutMs`，用户中断会结束等待。
- 编辑进行期间由编辑器或后台命令保存的内容，`edit_file` 会保留下来：它从保存后的内容重新开始，而不是直接覆盖。
- `read_file` 只读取文件一次，此前至少三次。期间被替换的文件只会呈现其中一个版本，不会前后拼接。
- 在沙盒下，图片下载被中止或超时时，不再连带其他调用的文件操作失败。
