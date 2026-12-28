# AMSP 客户端会回答对同一次调用的再次询问

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `amsp`, `docs`
- **PR:** [#2520](https://github.com/Prism-Shadow/penguin-harness/pull/2520), [#2399](https://github.com/Prism-Shadow/penguin-harness/pull/2399)

[English](2026-12-23-agent-client-asked-again.md)

调用获准之后，如果它的某个路径此时已指向工作区之外，服务器会再次询问。`AgentClient` 对每次调用只回答一次，不理会第二个问题，运行便一直等待，直到有人在别处回答。现在客户端会把每个问题都交给 `onApproval`，第三个参数中的 `outside` 列出这些路径，并标明再次询问的原因是哪一个。
