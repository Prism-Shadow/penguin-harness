# 并发安装同一 Skill、插件或 Hook 目录不再因共享暂存目录竞态报错

- **Date:** 2026-12-01
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2006](https://github.com/Prism-Shadow/penguin-harness/pull/2006)

[English](2026-12-01-serialize-skill-directory-replace.md)

当多个请求并发安装或替换同一个 Skill、插件 Skill 或 Hook 目录（例如并发安装插件或导入 Skill/Hook 压缩包）时，此前会共享同一个静态暂存路径 `.<name>.incoming` 并在 `rm` 与 `rename` 阶段互相踩踏，导致 `ENOENT`（HTTP 500）；卸载时的直接递归删除和无一致性校验的多文件列表读取，也会在并发更新期间产生部分误删或混配元数据与图标的问题。

## 细节

- `replaceSkillDirectory` 为每次写入使用独立的 `.incoming.<uuid>` 暂存目录，切换时先用单次 `rename` 移走旧目录再换入新目录（无进程内锁，遇并发 `rename` 冲突短重试，最终切换失败时不回滚旧快照），并在结束时尽力清理已替换的旧目录与失败暂存目录。
- `removeSkill` 与 `removeHook` 复用同一移走逻辑，使递归删除仅作用于点号前缀的 `.old.<uuid>` 兄弟目录，不会误删并发换入的新安装文件。
- `listInstalledSkills` 与 `listInstalledHooks` 在读取 `SKILL.md` / `hooks.json` 与 `icon.<ext>` 前后校验目录身份（`dev`、`ino`、`ctimeNs`），最多重试 8 次，避免并发切换时将不同版本的元数据/清单与图标混配返回。
