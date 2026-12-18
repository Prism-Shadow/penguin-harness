# 在 DI 检查中按结构匹配内联与具名回调选项类型

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `core`

[English](2026-12-18-di-callback-options.md)

扩展了内核签名检查器中的 `extendsExpr`，使其在双向比较中按成员结构桥接内联 `{ object }` 回调选项与等价的具名 `{ iface }` 方法形状，同时保持既有的 `object`/`object` 比较与具名 `satisfies` 规则不变。

## 细节

- 在 `packages/core/src/kernel/sig.ts` 中新增仅在至少桥接一个方法回调时生效的 `{ object }` <-> `{ iface }` 匹配逻辑，保持参数/返回值型变、必选/可选与可空键语义、opaque 边界以及基于对象标识的共归纳环检测。
- 在 `packages/core/test/gen-ifaces.test.ts` 中补充了跨包 `gen-ifaces` 回归测试。
