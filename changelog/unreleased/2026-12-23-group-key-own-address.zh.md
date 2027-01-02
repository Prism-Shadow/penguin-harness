# 余额查询与模型的协议检测只把分组密钥发往该分组的地址

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `model`, `project`, `platform`, `web`, `docs`
- **PR:** [#2519](https://github.com/Prism-Shadow/penguin-harness/pull/2519), [#2396](https://github.com/Prism-Shadow/penguin-harness/pull/2396)

[English](2026-12-23-group-key-own-address.md)

分组的请求发往其他地址时，模型库页面不再把分组密钥发给服务商的余额接口。指向网关的 DeepSeek、TokenDance 或 Penguin Go 分组显示「—」并说明原因，不发起任何查询。

## 细节

- 判断依据是该分组的请求所用地址的源（协议、主机和端口）：先取分组的 base URL，其次是服务端的 `DEEPSEEK_BASE_URL`，最后是服务商自己的地址。其他情况下，`GET …/models/balance` 返回新的错误码 `custom_base_url`。
- Penguin Go 的余额在分组所在的源上查询：`https://go.penguin.ooo`、`https://token.penguin.ooo` 或 `PENGUIN_GO_ORIGIN`。此前无论分组指向哪里，都在 `PENGUIN_GO_ORIGIN` 上查询。
- 用新的 base URL 检测模型协议时，分组密钥只发往分组自己的源。分组自身设置里的检测不变：仍会把已保存的密钥发往在那里填写的地址。
- ModelScope 分组中自带其他源 base URL 的模型不再收到分组的访问令牌。
