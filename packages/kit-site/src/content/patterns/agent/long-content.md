## Summary

Text longer than its space is cut where it says the least, and the whole of it is one step away. A path or an ID is cut in the middle, because its end tells the rows apart. A name is cut at the end and shown in full on hover and focus. Prose is clamped to a few lines with Show more. A log, code or a wide table scrolls inside its own frame. Errors and button labels are never cut: they wrap.

**Use when**

- A path, an ID, a name, a model, a branch, a URL, a message, a log or a table can be longer than the space it is given, at any width or in any language.

**Don’t use when**

- A list has too many items, not too long ones: see [Search and filter](/patterns/search-and-filter).

## Components used

- [Truncate](/docs/components/truncate): one line, cut at the end (`position="end"`) or in the middle (`position="middle"`), with the full text as its title.
- [Clamped text](/docs/components/clamped-text): prose cut after a number of lines, with Show more.
- [Tooltip](/docs/components/tooltip): the full text of a cut name, on hover and keyboard focus.
- [Log view](/docs/components/log-view), [Code block](/docs/components/code-block) and [Scroll area](/docs/components/scroll-area): long lines scroll inside their frame.
- [Table](/docs/components/table): columns that cut, and a frame that scrolls sideways.

## States

| Kind of text | Cut where | Full text |
|---|---|---|
| Path, ID, URL, branch, key | In the middle; the end stays (`tail="segment"` for a path) | Title and tooltip; Copy for an ID or a key |
| Name, title, model | At the end, on one line | Tooltip on hover and focus |
| Prose (a message, a description) | After 3 to 6 lines | Show more, in place |
| Log, code, terminal output | Not cut; scrolls sideways inside its frame | The frame itself |
| Wide table | Columns cut by the rules above; the table scrolls sideways inside its frame | The cell’s tooltip |
| Error, warning, button label | Never cut; wraps | Always shown |

## Behaviour rules

1. Cut a path, an ID, a URL, a branch or a key in the middle with `Truncate position="middle"`, so its end stays. For a path, keep the whole last segment (`tail="segment"`).
2. Cut a name, a title or a model at the end with `Truncate`; it puts the full text in its `title` when cut. Where the name must also be reachable by keyboard, wrap it in a `Tooltip` and pass `title=""` so only one shows. Don’t add a tooltip when nothing is cut.
3. Clamp prose to 3 to 6 lines with `ClampedText` and Show more, expanding in place. Don’t open a dialog to show the rest.
4. Never cut an error, a warning or a button label. Let it wrap, at any width and in any language; a button may grow taller, not wider than its container. A toast is the one exception: its title clamps at 3 lines and its description at 4, with the rest behind Details (DESIGN.md §Long content).
5. Scroll a log, code, terminal output or a wide table sideways inside its own frame. Nothing makes the page itself scroll sideways (DESIGN.md §Long content).
6. Offer Copy beside an ID, a key or a path that people paste elsewhere, so they never select a cut string.
7. Give every flex child that holds text `min-w-0`, so it can shrink and cut instead of pushing its row wider.
8. Use the code face for paths, IDs and keys. zh text may wrap between any two characters, except short zh status and error lines, which get `break-keep`.
9. Test every place with the worst case: the longest real path, a 64-character name, zh and en, at 390 px wide.

## Copy

| Moment | en | zh |
|---|---|---|
| Expand | Show more | 展开 |
| Collapse | Show less | 收起 |
| Copy | Copy path | 复制路径 |
| Copied | Copied | 已复制 |

## References

- Carbon Design System, [Overflow content](https://carbondesignsystem.com/patterns/overflow-content/): truncation at the end, in the middle and at the front; tooltips for the full text; never truncating critical information.
- GitHub Primer, [Truncate](https://primer.style/product/components/truncate/): one-line truncation with a max width and a title, and inline expansion.
- Apple Human Interface Guidelines, [Typography](https://developer.apple.com/design/human-interface-guidelines/typography): middle truncation for file names.
