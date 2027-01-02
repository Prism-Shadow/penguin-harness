# 接口检查不再为简单叶子类型编译 arktype

- **Date:** 2026-12-21
- **Type:** refactor
- **Scope:** `core`
- **PR:** [#2328](https://github.com/Prism-Shadow/penguin-harness/pull/2328)

[English](2026-12-21-core-leaf-type-fast-path.md)

普通原始类型、字面量和字面量联合（`"string"`、`"'a'"`、`"'a'|'b'"`、`"1"`、`"true"`）之间的可赋值判断改用纯 JavaScript 直接得出，不再用 arktype 编译两侧；插件 manifest 的 schema 也改为在第一次读取 manifest 时构建，而不是在模块导入时。

## 细节

- `dataExtends` 只对上述形式走快速路径，其余表达式（`"string > 0"` 这类约束、`"number.integer"` 这类关键字、数组、分组）照旧交给 arktype；新增的测试在一组叶子类型的全部两两组合上核对快速路径与 arktype 的结论一致。
- 在新进程里跑 400 对叶子判断，耗时从 3.9–6.5 ms 降到 1.1–1.6 ms；已判定的组合也不再往 arktype 进程级的注册表里添加节点。
