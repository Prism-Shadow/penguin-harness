# 登录被终止后，窗口会回到登录页

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[English](2027-01-01-revoked-sign-in-leaves.md)

服务器终止登录后（例如在另一个标签页退出登录），已打开的窗口可能仍停在原页面，看似还在登录，但所有操作都会失败，直到切走再切回窗口。现在连接一旦发现登录已失效就会通知页面，几秒内回到登录页。
