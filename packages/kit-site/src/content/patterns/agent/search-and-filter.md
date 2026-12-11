## Summary

A list is searched and filtered in place: results update as the person types, every filter that applies shows as a chip with its own remove button, and a count says how many items match out of how many. Each result shows the text it matched. Searching across the whole product is a different tool, the command palette. With no results, the empty state names what was searched and offers to clear it.

**Use when**

- A list, a table or a tree has more items than fit on one screen, or the person looks for one item by name.

**Don’t use when**

- The person wants to jump anywhere in the product: use the command palette ([Command](/docs/components/command)), opened with ⇧⌘P.
- The person picks one value for a field: use a [Combobox](/docs/components/combobox).

## Components used

- [Search input](/docs/components/search-input): the box, with its clear button and Escape to clear.
- [Badge](/docs/components/badge) with a remove button: an applied filter.
- [Dropdown menu](/docs/components/dropdown-menu) or [Popover](/docs/components/popover): where filters are chosen.
- [Empty](/docs/components/empty): no results (see [Empty states](/patterns/empty-states)).
- [Command](/docs/components/command): search across the product.

## States

| State | What shows |
|---|---|
| No query, no filters | The whole list; no count |
| Typing | The list filters after 150 ms of no typing; the count updates |
| Filters applied | A chip per filter, Clear all, the count |
| No results | The empty state naming the query and the filters, with Clear filters |
| Server search pending | The current results stay; a spinner in the search box |

## Behaviour rules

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

## Copy

| Moment | en | zh |
|---|---|---|
| Placeholder | Search sessions… | 搜索会话… |
| Filter chip | Project: penguin-harness | 项目：penguin-harness |
| Remove a filter (accessible name) | Remove the filter Project: penguin-harness | 移除筛选条件「项目：penguin-harness」 |
| Clear all | Clear all | 全部清除 |
| Count | 2 of 15 sessions | 15 个会话中的 2 个 |
| No results | No sessions match “`{query}`” with these filters · Clear filters | 在当前筛选条件下，没有会话匹配「`{query}`」 · 清除筛选 |

## References

- Carbon Design System, [Search](https://carbondesignsystem.com/patterns/search-pattern/) and [Filtering](https://carbondesignsystem.com/patterns/filtering/): instant filtering, applied filters as tags, clear all, result counts.
- GitHub Primer, [Empty states](https://primer.style/product/ui-patterns/empty-states/): no results after a search, with a way back.
- Nielsen Norman Group, [Applying filters: batch vs. interactive](https://www.nngroup.com/articles/applying-filters/).
