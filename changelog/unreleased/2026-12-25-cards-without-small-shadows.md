# Cards have a line and no small shadow

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `packages/kit`, `packages/kit-site`, `plugins/software-development`

[中文版](2026-12-25-cards-without-small-shadows.zh.md)

Cards look calmer: no small shadow under their outline, on any page.

## Details

- A card that opens something (an `interactive` Card or Item, an EntityCard with a stretched title) lost the small shadow under its outline and no longer lifts under the pointer: its ground takes a light tint, a stronger one while pressed.
- An `interactive` Item of the default variant got the hairline that the card had.
- The design guide says so with its date: a card is a quiet fill or a hairline, and only what floats has a shadow. The App Center's tiles are the named exception.
- The web design guide says the same, and one main action per view instead of per section.
