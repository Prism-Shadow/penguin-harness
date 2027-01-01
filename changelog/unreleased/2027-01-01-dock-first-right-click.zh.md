# 面板刚滑出时打开的菜单不再自己关掉

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[English](2027-01-01-dock-first-right-click.md)

面板滑出时把当前标签滚动到可见位置，会连带把面板内容横向推开：滑动中最多偏 11 像素，停下后仍偏 1 像素。菜单打开时这 1 像素一旦归位，菜单就会关闭，于是右键点击文件可能什么也不出现。面板现在不再滚动自己的内容。
