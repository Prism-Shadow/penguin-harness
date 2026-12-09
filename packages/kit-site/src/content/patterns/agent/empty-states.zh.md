## 概述

空的视图用一句话说明为什么是空的，并给出填补它的那一个操作。说哪句话取决于为什么空：还没有创建过、搜索或筛选没有匹配、用户已经全部处理完，或者内容加载失败。周围的标题和控件都保留，用户仍然可以修改导致这个结果的条件。

**适用于**

- 列表、表格、面板或页面没有内容可显示。

**不适用于**

- 内容还在加载：见[加载](/patterns/loading)。
- 内容加载失败：就地说明并提供「重试」，见[服务降级](/patterns/degraded-service)。错误不是空状态。
- 用户第一次使用整个产品：首次运行见[新手引导](/patterns/onboarding)，其中的空状态仍按本页规则来。

## 用到的组件

- [空状态 Empty](/docs/components/empty)：`EmptyMedia variant="icon"`、`EmptyTitle`、放操作的 `EmptyContent`。只有标题装不下必要信息时，才用 `EmptyDescription`。
- [按钮 Button](/docs/components/button)：那一个操作。
- [搜索框 Search input](/docs/components/search-input)：留在无结果状态的上方。

## 状态

| 为什么是空的 | 标题 | 操作 |
|---|---|---|
| 还没有创建过（首次使用） | 还没有 `{things}` | 创建第一个：新建会话、连接机器 |
| 搜索或筛选没有匹配 | 没有 `{things}` 匹配「`{query}`」（有筛选条件时一并写明） | 清除搜索，或清除筛选 |
| 全部处理完了 | 没有需要你处理的审批；没有未读消息 | 无 |
| 用户没有权限 | 你没有 `{thing}` 的访问权限 | 有途径时提供「申请访问」 |

## 行为规则

1. 按视图为什么是空的，选上表中的一行；按表格顺序，以第一条匹配的为准。
2. 只写一句话。只有用户需要、而标题装不下的信息（某个限制、找谁开通权限），才允许第二行。功能的概念放到文档里，最多给一个链接。
3. 最多一个操作，也就是填补空白的那个。只有首次使用时用主按钮样式；搜索或筛选后的操作用描边按钮。
4. 用引号写明搜索的内容，以及生效的筛选条件。提供撤销最可能原因的操作：清除搜索，或清除筛选。
5. 用户处理完了所有事（没有待审批、没有未读消息）时，直接说明，不提供任何操作，也不要庆祝。
6. 标题、搜索框、筛选和标签页都留在屏幕上，只有列表区域换成空状态。
7. 日常工作的视图里，媒体位置用 Lucide 图标，不用插画。只出现一次的首次运行页面可以用插画。
8. 空状态在列表原本占据的空间里居中，并保留这块空间，第一项出现时布局不跳动。
9. 不要显示「暂无数据」「这里什么都没有」，也不要显示只有表头没有行的空表格。

## 文案

| 场景 | en | zh |
|---|---|---|
| 首次使用 | No sessions yet · New session | 还没有会话 · 新建会话 |
| 首次使用 | No apps yet · Build an app | 还没有应用 · 构建应用 |
| 无结果 | No sessions match “`{query}`” · Clear search | 没有会话匹配「`{query}`」 · 清除搜索 |
| 有筛选时无结果 | No sessions match “`{query}`” with these filters · Clear filters | 在当前筛选条件下，没有会话匹配「`{query}`」 · 清除筛选 |
| 筛选后为空 | No archived sessions · Show all sessions | 没有已归档的会话 · 显示全部会话 |
| 全部完成 | Nothing is waiting for you | 没有需要你处理的审批 |
| 没有权限 | You don't have access to this project · Ask for access | 你没有这个 Project 的访问权限 · 申请访问 |

## 参考

- GitHub Primer，[Empty states](https://primer.style/product/ui-patterns/empty-states/)：空状态的类型、一个主要操作、保留周围的界面。
- Carbon Design System，[Empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/)：无数据、用户操作导致、出错和首次使用；标题、正文和操作。
- Atlassian Design System，[Empty state](https://atlassian.design/foundations/content/designing-messages/empty-state)：一句话说明这里放什么，再给一个开始的操作。
