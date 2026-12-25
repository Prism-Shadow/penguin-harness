# Four things pages did to kit parts by hand are props now

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `kit`

[中文版](2026-12-25-kit-insides.zh.md)

Pages changed the kit's parts with their own classes because the parts had no name for it. Now they have.

## Details

- `Button variant="link"` is as wide as its words, so it lines up with the text around it. It can still be pressed on a height of 24 px.
- `Button shape="pill"` has round ends, `Textarea variant="code"` takes code, and `Card flush` lets a table or a list reach the card's edges.
- In a `CardContent`, the rows of an `ItemGroup` without a frame start where the card's text starts.
- Inside the parts, colours, shadows and sizes come from named steps instead of numbers.
