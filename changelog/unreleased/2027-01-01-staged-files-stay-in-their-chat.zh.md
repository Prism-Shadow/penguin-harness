# 查看其他对话后，原对话中未发送的文件会保留

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2636](https://github.com/Prism-Shadow/penguin-harness/pull/2636)

[English](2027-01-01-staged-files-stay-in-their-chat.md)

在对话输入框中添加文件后，打开另一个对话再回来，文件会悄悄消失，已输入的文字则仍在。现在文件也会保留，正在进行的上传在离开期间继续。

## 细节

- 问题始于 [#2167](https://github.com/Prism-Shadow/penguin-harness/pull/2167)：页面一离开视野，文件就被丢弃。
- 每个对话各自保留自己的文件，直到文件发送或移除、对话被删除，或页面重新加载。两台机器上 id 相同的对话互不影响。
