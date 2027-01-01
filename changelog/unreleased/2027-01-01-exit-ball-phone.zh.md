# 在手机上，全屏应用的退出按钮不再挡住应用自己的按钮

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `web`、`library/workbench`
- **PR:** [#2626](https://github.com/Prism-Shadow/penguin-harness/pull/2626)

[English](2027-01-01-exit-ball-phone.md)

页面宽度小于 768px 时，全屏工作台的圆形**退出全屏**按钮在每次打开页面时都先收起。以前它停在右下角，会压在应用的“添加”或“下一步”上。点屏幕边缘的把手可以让它出来，把手在窄页面上宽 24px，原来是 14px。更宽的页面没有变化。
