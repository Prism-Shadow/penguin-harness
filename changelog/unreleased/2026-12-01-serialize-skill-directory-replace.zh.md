# 并发安装同一 Skill、插件或 Hook 目录不再因共享暂存目录竞态报错

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2006](https://github.com/Prism-Shadow/penguin-harness/pull/2006)

[English](2026-12-01-serialize-skill-directory-replace.md)

当多个请求并发安装或替换同一个 Skill、插件 Skill 或 Hook 目录（例如并发安装插件或导入 Skill/Hook 压缩包）时，此前会共享同一个静态暂存路径 `.<name>.incoming` 并在 `rm` 与 `rename` 阶段互相踩踏，导致 `ENOENT`（HTTP 500）；卸载时的直接递归删除和无一致性校验的多文件列表读取，也会在并发更新期间产生部分误删或混配元数据与图标的问题。

## 细节

- `replaceSkillDirectory` 在无变化检查与暂存前先规范化相对路径并拒绝重复路径，随后在独立的 `.incoming.<uuid>` 暂存目录写入内容，仅用单次 `rename` 移走旧目录（不对在线路径调用 `rm`）；仅在目标冲突（`EEXIST` / `ENOTEMPTY`）时重新移走目标目录，对暂存侧共享冲突（`EBUSY` / `EPERM` / `EACCES`）直接重试 `rename` 以免误丢并发换入的新安装，并使用 `fs.rm` 内置有限重试清理已替换的 `.old.<uuid>` 与失败暂存目录。
- `removeSkill` 与 `removeHook` 复用同一移走逻辑，使递归删除仅作用于点号前缀的 `.old.<uuid>` 兄弟目录，不会误删并发换入的新安装文件；若删除移走后的目录失败（如只读目录），在原路径仍为空时尽量恢复原目录并继续抛出错误。
- `listInstalledSkills` 与 `listInstalledHooks` 先按文件名过滤点号前缀条目再检查目录类型（避免消失的隐藏目录在 `DT_UNKNOWN` 文件系统上导致整个列表返回空），并在读取 `SKILL.md` / `hooks.json` 与 `icon.<ext>` 前后做尽力而为的目录身份校验（`dev`、`ino`、`ctimeNs`），总计最多 8 次尝试（持续并发切换时可能跳过该条目，且受文件系统 inode/`ctime` 精度限制）；`lstat` 的真实 I/O 错误直接抛出而非视作不存在。
