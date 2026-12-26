# Agent 浏览器按下前先检查点击、输入后读回字段、等页面静下来再测量

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `browser-automation`, `library/machine`, `docs`
- **PR:** [#2112](https://github.com/Prism-Shadow/penguin-harness/pull/2112)

[English](2026-12-09-browser-input.md)

`penguin browser click` 和 `type` 像人一样操作并报告实际发生了什么；操作结果在页面静下来时立即测量，不再固定等一秒；新增的 `penguin browser wait` 取代轮询循环和固定等待。

## 点击

- 按下之前，点击会确认元素仍在文档中、可见、可用且不再移动，用鼠标滚轮分步把它滚动到视野内（元素在三屏之外或滚轮够不到时改用 `scrollIntoView`），并用命中测试确认该点下的元素就是目标或在目标之内。按下前的停顿里会再检查一次，元素若已移动，会跟过去一次。
- 目标被遮挡时不按下任何东西，调用以 `target_covered` 失败，并指出遮挡它的元素（如 `div.cookie-banner "We use cookies"`）。`target_missing`、`target_hidden`、`target_disabled`、`target_unstable`、`target_not_editable` 和 `invalid_selector`（HTTP 422）说明 `click`、`type` 或 `wait` 为何什么也没做；页面已稳定而元素不存在时，约半秒即失败。一次点击绝不会重复发送。
- 选择器可以深入开放的 shadow root 和同源 iframe。
- 指针按标签页记住自己的位置，沿弧线移到元素内侧 60 % 区域中的一点：8–25 步，按 Fitts 定律用时 150–650 ms，采用最小加加速度缓动，随后停顿 30–80 ms、按住 50–110 ms。每个手势都作为 `pointer: {kind, points}` 随 `builtin_browser_activity` 事件发布，供浏览器面板绘制；机器上 Agent 的手势经 hub 通道的 `activity` 命令送到 hub 的窗口。

## 输入

- 不超过 64 个字符、且都能在美式键盘上打出的文字逐键输入，可信的按键事件间隔 35–110 ms，不再追加合成的 `input`/`change` 事件；其他文字仍一次插入。
- 输入后读回字段。结果带有 `typed: {match, value}`；页面改动了文字时，CLI 打印一行 `field:`；字段什么也没接收时，调用在 `--submit` 按下回车之前失败。密码字段的值从不报告。

## 等待

- `exec`、`click` 和 `type` 之后固定一秒的等待改为等页面静下来：已加载完毕、连续 250 ms 没有 DOM 变化且顶层框架没有跳转，最多 3 秒。
- `penguin browser wait <selector> | --text <text> | --gone <selector> [--timeout <s>]`（路由 `POST /api/builtin-browser/tabs/:tab/wait`）在页面里等到元素可见、文字出现或元素消失，可跨越一次跳转；超时是失败结果，退出码为 1。
- 真实 Chromium 的页面脚本测试以 `--password-store=basic` 启动 Chromium，不再卡在一个永不应答的桌面密钥环上。
