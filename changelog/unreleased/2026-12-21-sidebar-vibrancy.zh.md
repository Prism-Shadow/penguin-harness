# Frost 主题的侧边栏透出 macOS 的侧边栏材质

- **Date:** 2026-12-21
- **Type:** feature
- **Scope:** `desktop`, `web`, `kit`, `ui`

[English](2026-12-21-sidebar-vibrancy.md)

在 macOS 上使用 Frost 主题时，桌面窗口的侧边栏以及内容区四周的窗口底色变为半透明，透出系统的侧边栏材质，和访达、邮件一样。内容区、Dock、菜单和对话框保持不透明。

## 细节

- 主题包通过新的 `--ui-shell-nav-vibrant` Token（套件中的 `--sidebar-vibrant`）启用；Frost 在浅色和深色下都已设置，Primer、Console 和 Doodle 的侧边栏保持不透明。
- 开启 macOS 的“减少透明度”、设置了壁纸，以及在浏览器、Windows 和 Linux 上，都不使用材质。
- 窗口在前台和后台时的材质外观跟随系统。
- 窗口打开时先是页面本身的颜色，页面显示出来之后才透出桌面。
