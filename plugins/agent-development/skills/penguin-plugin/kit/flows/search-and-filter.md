# Search and filter

Filter in place as the person types, and show every filter that applies.

1. Search, filtering as you type
2. Applied filters, each removable
3. How many match
4. The match, highlighted

## Guidelines

- Filter the list in place as the person types.
- Show every applied filter as a chip with its own remove button.
- Show how many results match, out of how many.
- Highlight the matched text in each result.
- With no results, name what was searched and offer to clear the filters.

## Do and don’t

**Do**

Each filter shows, and each comes off on its own.
**Don’t**

A dot on Filter is all that says two filters apply.
**Do**

It names the query and clears the filters in one press.
**Don’t**

“No results” leaves the person to guess why.
**Do**

The highlight shows why each row matched, even on a field the list hides.
**Don’t**

Nothing shows why “Bump Vite and fix the build” matched “flaky”.

## Related

- [Search input](../search-input.md)
- [Command](../command.md)
- [Badge](../badge.md)
- [Empty states](../flows/empty-states.md)
- [Keyboard shortcuts](../flows/keyboard-shortcuts.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A list is searched and filtered in place: results update as the person types, every filter that applies shows as a chip with its own remove button, and a count says how many items match out of how many. Each result shows the text it matched. Searching across the whole product is a different tool, the command palette. With no results, the empty state names what was searched and offers to clear it.

**Use when**

- A list, a table or a tree has more items than fit on one screen, or the person looks for one item by name.

**Don’t use when**

- The person wants to jump anywhere in the product: use the command palette ([Command](../command.md)), opened with ⇧⌘P.
- The person picks one value for a field: use a [Combobox](../combobox.md).

### Components used

- [Search input](../search-input.md): the box, with its clear button and Escape to clear.
- [Badge](../badge.md) with a remove button: an applied filter.
- [Dropdown menu](../dropdown-menu.md) or [Popover](../popover.md): where filters are chosen.
- [Empty](../empty.md): no results (see [Empty states](../flows/empty-states.md)).
- [Command](../command.md): search across the product.

### States

| State | What shows |
|---|---|
| No query, no filters | The whole list; no count |
| Typing | The list filters after 150 ms of no typing; the count updates |
| Filters applied | A chip per filter, Clear all, the count |
| No results | The empty state naming the query and the filters, with Clear filters |
| Server search pending | The current results stay; a spinner in the search box |

### Behaviour rules

1. Filter the list in place as the person types, 150 ms after the last key. Don’t make them press Enter or open a results page.
2. Search the product as a whole from the command palette (⇧⌘P), not from a list’s own box.
3. Show each applied filter as a chip with its own remove button, named as “Field: value” (“Project: penguin-harness”). Never hide applied filters behind a button with a dot.
4. When any query or filter applies, show Clear all and the count: “2 of 15 sessions”. Announce the count through `role="status"`.
5. Highlight the matched text in each result, with a neutral fill and medium weight, not a status color.
6. Match without regard to case and accents, and on any word in the name, not only its start.
7. With no results, show the empty state with the query in quotes and the filters, and one action: Clear filters if any apply, otherwise Clear search.
8. Escape in a box with text clears it; in an empty box it passes through (the Search input does this).
9. Keep the query and the filters while the person is in the view and when they come back to it; put them in the URL so a filtered view can be shared.
10. While a server search is pending, keep the previous results on screen and show a spinner in the search box; don’t blank the list.

### Copy

| Moment | en | zh |
|---|---|---|
| Placeholder | Search chats… | 搜索对话… |
| Filter chip | Project: penguin-harness | 项目：penguin-harness |
| Remove a filter (accessible name) | Remove the filter Project: penguin-harness | 移除筛选条件「项目：penguin-harness」 |
| Clear all | Clear all | 全部清除 |
| Count | 2 of 15 sessions | 15 个会话中的 2 个 |
| No results | No chats match “`{query}`” with these filters · Clear filters | 在当前筛选条件下，没有对话匹配「`{query}`」 · 清除筛选 |
