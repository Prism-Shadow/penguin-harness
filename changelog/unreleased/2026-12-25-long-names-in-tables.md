# A long name in a table no longer pushes the amounts out of view

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `kit`, `plugins`

[中文版](2026-12-25-long-names-in-tables.zh.md)

In an app that an Agent makes from the quote or dashboard example, one long word in a product's name could push the amounts and the total out of view. Such names now wrap, and so does a long word in a note. The figures of a quote also add up as they are shown: before, a price of 33.335 was shown as $33.34 but calculated as 33.335. On a phone, the count and the price of a line stand under its name.

For developers, `TableCell` has a new prop `wrap`, for cells that hold what people type.
