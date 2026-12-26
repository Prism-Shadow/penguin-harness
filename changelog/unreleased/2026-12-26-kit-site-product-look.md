# The kit's site looks like PenguinHarness

- **Date:** 2026-12-26
- **Type:** fix
- **Scope:** `packages/kit-site`

[中文版](2026-12-26-kit-site-product-look.zh.md)

The Penguin Kit site showed every part in the kit's bare look, with other fonts, colors, corners and spacing than the Web App. It now shows them in Frost, the theme the app starts with, in light and dark.

## Details

- A theme menu in the header switches between PenguinHarness's look and the kit alone. The choice is remembered, reaches every framed preview, and can be linked with `?look=kit` or `?look=product`.
- The Tokens and Density pages show the sizes of the look on screen. Pages that name sizes in pixels say that these are the kit's own.
- The palette on the Color page copies the values of either look as OKLCH, hex or RGB, and includes the colors for kinds.
- The Installation page explains how to give a project the PenguinHarness look.
- The gallery's comparison uses new pictures of the current app.
- A new check, `check:look`, compares the site's design tokens with the Web App's in light and dark, and names each one that differs. It runs with the site's tests.
