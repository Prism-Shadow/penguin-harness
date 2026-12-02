# 在全部文件工具中拦截密钥配置文件并通过 `FsPort` 解析符号链接

- **Date:** 2026-12-02
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2025](https://github.com/Prism-Shadow/penguin-harness/pull/2025)
- **Issue:** [#2014](https://github.com/Prism-Shadow/penguin-harness/issues/2014)

[English](2026-12-02-file-tools-secret-store-guard.md)

此前 `write_file` 与 `edit_file` 未拦截 `.project_config.toml` 和 `.vault.toml`，可覆盖或编辑这两个文件并在 unified diff 中回显原有明文凭据；同时 `read_file` 直接调用宿主进程的 `node:fs/promises` `realpath` 而非会话注入的 `FsPort`。本次在 `read_file`、`write_file` 与 `edit_file` 之间统一了密钥文件检测，并将符号链接与文件锁路径解析全部改为经由 `FsPort` 执行。

## 细节

- 在 `@prismshadow/penguin-core` 中新增 `secret-store.ts`，并接入 `read_file`、`write_file` 与 `edit_file`，在执行 `stat`、读取旧内容、计算 diff、创建父目录或写入文件之前拒绝访问 `.project_config.toml`、`.vault.toml`、它们的原位 `atomicWriteFile` 临时目录与文件（`..vault.toml.tmp-*`、`..project_config.toml.tmp-*`）、共享密钥文件 `(dev, ino)` 标识的硬链接（`nlink > 1`），以及已配置密钥文件或 `agent_state/.vault.toml` 符号链接指向的底层文件（含尚未创建的目标及 `.tmp-*` 临时路径）；字面路径命中时在接触延迟沙箱 `FsPort` 之前即直接返回。
- 通过注入的 `FsPort` 按文件系统顺序逐段展开路径（在主路径展开与已配置密钥文件校验阶段对不确定的元数据错误采取默认拒绝并透传 `AbortSignal`），在压缩门控与写入工具两侧同步校验解析后的会话 scratchpad 边界，将文件锁键名查询改为经由 `FsPort` 执行，在属主私有的 `0o700` `.tmp-*` 目录内以排他模式（`wx`）创建原子写临时文件并通过精简的 `-e` 引导在 `stdin` 上传输受限辅助进程源码，同时在逐级创建子目录、替换落盘与清理临时文件全过程中绑定目标父目录。
- 扩展匹配规则以覆盖大小写变体、40 跳与中间跳符号链接链、指向尚未创建密钥文件的悬空符号链接，以及 Windows 盘符/UNC/设备前缀、当前 WSL 发行版 UNC 路径、尾部点号/空格与 NTFS 备用数据流后缀，同时保持所有工具的名称、描述与参数 schema 字节级不变。
