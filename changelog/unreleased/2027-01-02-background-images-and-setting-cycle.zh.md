# 将 BackgroundImages 与账号偏好路由从 library/auth 迁入 library/setting 并打破循环依赖

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/setting`, `library/auth`, `server`
- **PR:** [#2640](https://github.com/Prism-Shadow/penguin-harness/pull/2640)

[English](2027-01-02-background-images-and-setting-cycle.md)

将自定义背景图存储（`BackgroundImageStore`、`BackgroundImagesRepo`、`user_background_images` DDL）、`account-settings.ts` 以及 `GET|PUT /api/me/prefs` 与 `GET|PUT /api/me/background-image` 从 `@prismshadow/penguin-library-auth` 迁回 `@prismshadow/penguin-library-setting`，彻底消除 `library/auth <-> library/setting` 未声明循环依赖。

## 细节

- 在 `@prismshadow/penguin-library-setting` 新增 `BackgroundImageStore`、`BackgroundImagesRepo`（独立 `BackgroundImageModule`）、`user_background_images` DDL（并入 `SETTINGS_SCHEMA`）、`account-settings.ts` 与 `accountPrefsRoutes`，并删除原路由中重复的 `UiPrefs` / `DraftShortcut` 拷贝。
- 从 `@prismshadow/penguin-library-auth` 删除 `AccountDataModule`、`account-data.ts`、`account-settings.ts` 与 `repos/background-images.ts`，通过窄端口 `MeSettingsReader` 清空 `library/auth` 对 `library/setting` 与 `library/workspace` 的全部引用。
- `packages/server/src/http/routes/me.ts` 在 `/api/me` 下组合 `meRoutes`、`accountPrefsRoutes` 与 `draftsRoutes`，对外 HTTP 路径与 DTO 重导出保持不变。
