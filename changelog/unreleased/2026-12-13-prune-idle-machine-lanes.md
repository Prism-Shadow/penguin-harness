# Prune idle machine transport lanes

- Date: 2026-12-13
- Type: fix
- Scope: `library/machine`
- PR: [#2181](https://github.com/Prism-Shadow/penguin-harness/pull/2181)
- Issue: [#2061](https://github.com/Prism-Shadow/penguin-harness/issues/2061)

[中文版](2026-12-13-prune-idle-machine-lanes.zh.md)

The machine transport now releases an address's queue entry when its last operation settles, including failed operations.

## Queue ordering

An older operation leaves a newer queue entry in place. Work for the same address still runs in order, and different addresses can proceed independently.
