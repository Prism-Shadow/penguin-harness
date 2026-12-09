## Summary

An empty view says in one line why it is empty and offers the one action that fills it. Which line depends on why it is empty: nothing has been made yet, a search or filter matched nothing, the person cleared everything, or the content failed to load. The header and controls around it stay, so the person can still change what led here.

**Use when**

- A list, a table, a panel or a page has nothing to show.

**Don't use when**

- The content is still loading: see [Loading](/patterns/loading).
- The content failed to load: say so in its place with Retry, as [Degraded service](/patterns/degraded-service) shows. An error is not an empty state.
- The whole product is new to the person: the first run is covered by [Onboarding](/patterns/onboarding); its empty state follows the rules here.

## Components used

- [Empty](/docs/components/empty): `EmptyMedia variant="icon"`, `EmptyTitle`, `EmptyContent` for the action. `EmptyDescription` only when the title cannot carry the fact on its own.
- [Button](/docs/components/button): the one action.
- [Search input](/docs/components/search-input): stays above the no-results state.

## States

| Why it is empty | Title | Action |
|---|---|---|
| Nothing made yet (first use) | No `{things}` yet | Create the first one: New session, Connect machine |
| Search or filter matched nothing | No `{things}` match “`{query}`” (with the filters named when there are any) | Clear search, or Clear filters |
| Everything is done | Nothing is waiting for you; No unread messages | None |
| The person has no access | You don't have access to `{thing}` | Ask for access, when there is a way to |

## Behaviour rules

1. Pick the row of the table above by why the view is empty; the first match wins, in the table's order.
2. Write one line. A second line is allowed only for a fact the person needs and the title cannot hold (a limit, who can grant access). The concept of the feature goes in the docs, behind a link if at all.
3. Offer at most one action, the one that fills the space. Give it the primary look on first use only; after a search or filter it is outline.
4. Name what was searched for, in quotes, and the filters that apply. Offer the action that undoes the most likely cause: clear the search, or clear the filters.
5. When the person has finished everything (no approvals, no unread messages), say so plainly and offer nothing. Don't celebrate.
6. Keep the header, the search box, the filters and the tabs on screen. Only the list area is replaced by the empty state.
7. Use a Lucide icon in the media slot, not an illustration, in any view a person works in every day. An illustration is allowed on a first-run page that is shown once.
8. Centre the empty state in the space the list would take, and keep that space, so the layout doesn't jump when the first item arrives.
9. Never show "No data", "Nothing here" or an empty table header with no rows.

## Copy

| Moment | en | zh |
|---|---|---|
| First use | No sessions yet · New session | 还没有会话 · 新建会话 |
| First use | No apps yet · Build an app | 还没有应用 · 构建应用 |
| No results | No sessions match “`{query}`” · Clear search | 没有会话匹配「`{query}`」 · 清除搜索 |
| No results with filters | No sessions match “`{query}`” with these filters · Clear filters | 在当前筛选条件下，没有会话匹配「`{query}`」 · 清除筛选 |
| Filter with nothing in it | No archived sessions · Show all sessions | 没有已归档的会话 · 显示全部会话 |
| All done | Nothing is waiting for you | 没有需要你处理的审批 |
| No access | You don't have access to this project · Ask for access | 你没有这个 Project 的访问权限 · 申请访问 |

## References

- GitHub Primer, [Empty states](https://primer.style/product/ui-patterns/empty-states/): the kinds of empty state, one primary action, keeping the surrounding UI.
- Carbon Design System, [Empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/): no data, user action, error and first use; title, body and action.
- Atlassian Design System, [Empty state](https://atlassian.design/foundations/content/designing-messages/empty-state): a sentence on what goes here and an action to start.
