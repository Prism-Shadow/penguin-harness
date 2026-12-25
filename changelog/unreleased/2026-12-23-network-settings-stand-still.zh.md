# 加载 Provider 时，网络设置不再跳动

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `setting`

[English](2026-12-23-network-settings-stand-still.md)

网速较慢时，「设置 › 服务端」里的上传限制和资源限制会在连通性测速的 Provider 列表出现时下移。现在测速卡片在页面最后，其他内容不会移动。

## 细节

- 「测速」按钮所在的一行改名为「全部 Provider」，并说明测的是已保存的设置。
