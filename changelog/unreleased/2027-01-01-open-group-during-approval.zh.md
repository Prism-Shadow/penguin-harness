# 等待审批时展开的步骤组会保持展开

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[English](2027-01-01-open-group-during-approval.md)

在「标准」和「展开」显示方式下，有步骤等待审批时，所在的组会一直展开。此前这段时间里每次点击组标题都被记为收起，即使读者收起后又重新展开，运行结束时该组仍会折叠，已展开的工具行也一并收起。现在每次点击在展开与收起之间切换，并以最后一次的选择为准。
