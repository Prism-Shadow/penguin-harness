# 新建 Agent、频道、组织、Project 和工单只需要填名称

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `agent`, `organization`, `project`, `web`

[English](2026-12-25-ids-from-names.md)

以前新建 Agent、频道、组织或 Project 要先填 id。现在只填名称，id 会根据名称生成。想自己定 id，可以展开表单末尾的「详细」。新建工单的 id 短名也放在那里。生成的 id 被占用时会自动在后面加数字；自己填的 id 被拒绝时，「详细」会自动展开并说明原因。创建过程中也可以随时取消。
