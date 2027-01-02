# Move BackgroundImages and account prefs routes from library/auth to library/setting

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/setting`, `library/auth`, `server`
- **PR:** [#2640](https://github.com/Prism-Shadow/penguin-harness/pull/2640)

[中文版](2027-01-02-background-images-and-setting-cycle.zh.md)

Moved custom background-image storage (`BackgroundImageStore`, `BackgroundImagesRepo`, `user_background_images` DDL), `account-settings.ts`, and `GET|PUT /api/me/prefs` + `GET|PUT /api/me/background-image` out of `@prismshadow/penguin-library-auth` into `@prismshadow/penguin-library-setting`, eliminating the undeclared `library/auth <-> library/setting` dependency cycle.

## Details

- Added `BackgroundImageStore`, `BackgroundImagesRepo` (registered in `BackgroundImageModule`), `user_background_images` DDL (in `SETTINGS_SCHEMA`), `account-settings.ts`, and `accountPrefsRoutes` to `@prismshadow/penguin-library-setting`, dropping the 135-line duplicate `UiPrefs` / `DraftShortcut` definitions in favor of the canonical API facade types.
- Removed `AccountDataModule`, `account-data.ts`, `account-settings.ts`, and `repos/background-images.ts` from `@prismshadow/penguin-library-auth`; introduced the narrow `MeSettingsReader` port in `me-routes.ts` so `library/auth` has zero imports from `library/setting` or `library/workspace`.
- Updated `packages/server/src/http/routes/me.ts` to compose `meRoutes`, `accountPrefsRoutes`, and `draftsRoutes` under `/api/me` while keeping all external endpoints and DTO re-exports intact.
