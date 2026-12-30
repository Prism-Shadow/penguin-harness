# @prismshadow/penguin-kit

The Web App's second component library: Base UI underneath, shadcn/ui's names and props on top, our own look. The tool of the same name, `penguin-kit` (`scripts/penguin-kit.mjs`, and core's bin), builds plugins and has nothing to do with it. It holds the parts that the first screens use. More parts come with the screens that need them, taken from the full kit, where the design guide (`DESIGN.md`, which some comments name), the documentation site and the scripts that write `src/index.ts`, `styles/layout.css` and the motion tokens are.

## Which library to use

- **Every screen of the app and of its plugins**: `@prismshadow/penguin-kit`.
- **The docs, the landing page and the gallery**: `@prismshadow/penguin-ui`, as before. In the app it serves only plugins that somebody has installed and that were built on it (`packages/web/src/older-plugins`).

## Adding a part

Take it over whole, from the full kit. A screen doesn't change a part from outside, and draws no copy of one.
