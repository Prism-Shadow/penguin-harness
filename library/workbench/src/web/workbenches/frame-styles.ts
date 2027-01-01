/** Where the base stylesheet is served from (packages/web/public). */
export const WORKBENCH_THEME_HREF = "/workbench-ui.css";

/** Marks the shared components' stylesheet the server writes into a page compiled from TSX. */
export const PENGUIN_UI_ATTR = "data-penguin-ui";

/**
 * Names copied before the token contract reached the frame, kept because pages may read them:
 * the app's body font stack and Tailwind's gray scale (with the theme's overrides).
 */
export const LEGACY_THEME_VARS = [
  "--font-app-sans",
  "--color-gray-50",
  "--color-gray-100",
  "--color-gray-200",
  "--color-gray-300",
  "--color-gray-400",
  "--color-gray-500",
  "--color-gray-600",
  "--color-gray-700",
  "--color-gray-800",
  "--color-gray-900",
  "--color-gray-950",
] as const;

export function applyFrameStyles(doc: Document) {
  const { head, documentElement: root } = doc;
  // First in the head, so the page's own rules come after it and win. Skip when the page already
  // carries `@prismshadow/penguin-ui` (its own stylesheet or root marker), because unlayered rules
  // in workbench-ui.css would out-rank Tailwind v4 `@layer` utilities and theme recipes.
  if (
    root.getAttribute(PENGUIN_UI_ATTR) === null &&
    head.querySelector(`link[${PENGUIN_UI_ATTR}]`) === null &&
    head.querySelector(`link[href="${WORKBENCH_THEME_HREF}"]`) === null &&
    head.querySelector("link[data-workbench-base]") === null
  ) {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = WORKBENCH_THEME_HREF;
    head.prepend(link);
  }
}
