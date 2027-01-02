# 将 AppEnv 与 Amr 归位至 library/auth、净化 library/http 并清理 AppEnv.sessionVia

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/auth`, `library/setting`, `library/plugin`, `library/workspace`, `library/session`, `library/organization`, `library/messaging`, `library/model`, `library/observability`, `library/trace`, `library/workbench`, `server`, `plugins/browser-automation`, `plugins/storage`
- **PR:** [#2638](https://github.com/Prism-Shadow/penguin-harness/pull/2638)

[English](2027-01-02-http-auth-cycle-and-amr.md)

将 `AppEnv`、`AuthContext` 与新引入的不可变深度冻结 `Amr` 值对象统一归位至 `library/auth`，让 `library/http` 彻底回归无认证、无用户目录依赖的纯 HTTP 基础库，消除 `@prismshadow/penguin-library-http` 与 `@prismshadow/penguin-library-auth` 之间的工作区循环依赖，并从类型化的 Hono `AppEnv` 中移除遗留的 `sessionVia`。

## 细节

- 新增 `Amr`（`library/auth/src/amr.ts`，经 `@prismshadow/penguin-library-auth/amr`、`@prismshadow/penguin-library-auth/app-env`、`@prismshadow/penguin-library-auth` 与 `@prismshadow/penguin-server/plugin` 导出）：在 RFC 8176 AMR 语义之上按 PenguinHarness 本地策略校验标签格式并拒绝互斥的宿主机来源组合（`token`、`remote`、`desktop`、`setup`），深度冻结类、原型、实例与数组，并在模块内对已缓存的小规模规范标签集合做有界单例驻留。
- 将 `AppEnv` 迁入 `library/auth/src/app-env.ts` 与 `AuthContext`、`Amr` 同源维护，保持 `AuthContext.amr` 为冻结 `readonly string[]`，在 `AppEnv` 上保持 `authContext?: AuthContext` 可选并新增可选 `amr?: Amr`，同时从类型化的 `AppEnv` 删除 `sessionVia`。
- 将 `library/http` 中的 `jsonCompression`、`jsonValidators`、`attributedProjectId` 改为面向 Hono 泛型 `Env`，并从 `library/http/package.json` 移除 `@prismshadow/penguin-library-auth` 与 `@prismshadow/penguin-library-principal` 依赖。
- 在 `AuthSessionsRepo` 与 `sessionIsLive` 强制执行宿主机来源互斥并拒绝 cookie 持久化 `token` 来源（签发时拒绝，读到被篡改的数据库行时 fail-closed）。
- 将后端路由、中间件、`requireHuman` 与内置插件中的 `c.var.sessionVia` 判断统一迁移为 fail-closed 的 `c.var.amr` / `resolveRequestAmr(c.var)` 检查（`.isToken`、`.isDesktop`、`.isSetup`、`.isHuman`）。
- `SessionVia` 仍保留在 `Auth` 与 WebSocket `UpgradeCaller` 契约（及 `GET /api/me` 的 `projectSessionVia` 投影）中，仅从类型化的 Hono `AppEnv` 中移除。

## 兼容性

- **源码级破坏性变更**：从类型化的 `AppEnv["Variables"]` 移除 `sessionVia` 并将 `AppEnv` 从 `@prismshadow/penguin-library-http/app-env` 迁至 `@prismshadow/penguin-library-auth/app-env` 需要同步更新 TypeScript 导入路径与读取方式（改读 `c.var.amr` 或 `resolveRequestAmr(c.var)`）。
- `AuthContext.amr` 保持 `readonly string[]` 的 ABI 形状不变（运行时连同外层 `AuthContext` 与 `user` 一并冻结），`src/ifaces.json` 零变更，已部署插件中调用 `.includes()` 或序列化 `authContext` 的逻辑完全不受影响。
- `authMiddleware` 与 socket `fetchAs` 入口在运行时仍保留对 Hono 上下文 `sessionVia` 的兼容写入，确保旧版已安装、内联了旧 `requireHuman` 或读取 `c.var.sessionVia` 的第三方插件在重新打包前保持原有行为。
- **跨包插件消费指引**：`Amr` 的单例驻留仅在单个模块实例内生效且有上界（最多 8 个标签、128 个键字符、256 条缓存），仅对同一模块内已缓存集合保证引用相等（`===`）。独立打包的插件应通过 `resolveRequestAmr(c.var)` 解析请求 AMR（同时兼容只写 `authContext.amr` 的宿主机），并使用谓词属性（`.isToken`、`.isHuman`、`.isDesktop`、`.isSetup`、`.has(...)`）判断，切勿与另一 bundle 的 `Amr` 常量直接做 `===` 比较。
