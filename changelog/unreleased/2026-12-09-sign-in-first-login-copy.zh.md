# 登录页用一句话说明首次登录链接在哪里

- **Date:** 2026-12-09
- **Type:** fix
- **Scope:** `web`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[English](2026-12-09-sign-in-first-login-copy.md)

登录表单下方原来的两段长说明改为一句话：「首次登录请查看**控制台窗口**显示的登录链接。」找回密码的说明收进默认
收起的**忘记密码怎么办？**折叠行，展开后说明管理员如何用 `penguin server reset-admin-password` 重置密码（命令
独占一行，旁有复制按钮），其他账号则请管理员重置。桌面应用的窗口改为显示「重新启动 PenguinHarness 桌面应用
即可自动登录。」，因为桌面应用不打印登录链接。
