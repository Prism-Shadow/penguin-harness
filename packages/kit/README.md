# @prismshadow/penguin-kit

The Web App's second component library: Base UI underneath, shadcn/ui's names and props on top, our own look. The tool of the same name, `penguin-kit` (`scripts/penguin-kit.mjs`, and core's bin), builds plugins and has nothing to do with it. It holds the parts that the first screens use. More parts come with the screens that need them, taken from the full kit, where the design guide (`DESIGN.md`, which some comments name), the documentation site and the scripts that write `src/index.ts`, `styles/layout.css` and the motion tokens are.

## Which library to use

- **A screen that is drawn anew, or one that already imports the kit**: `@prismshadow/penguin-kit`. Put `style-penguin` on its outermost element; dialogs, menus and tooltips need nothing.
- **Every other screen, the docs, the landing page and the gallery**: `@prismshadow/penguin-ui`, as before.
- One screen doesn't mix the two. The app's shared parts that are still on `penguin-ui`, such as the model picker, may stand in a dialog of the kit.

`packages/web/src/kit-beside` joins the two while both are here: the style sheets, Escape, and the question about unsaved changes.

## Adding a part

Take it over whole, from the full kit. A screen doesn't change a part from outside, and draws no copy of one.
