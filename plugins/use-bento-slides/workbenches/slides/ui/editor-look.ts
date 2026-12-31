// The editor inside this page. Bento draws itself as an app of its own, with a bar, a title, a save
// button and a column of settings; here it is one part of a page that has those already. Everything
// below goes in beside its code, which stays as it was released: its colour variables and class
// names are the ones of the version in vendor/ (test/editor-look.test.ts says when one is gone).
// The slides themselves keep the deck's own colours and fonts, whatever the app's look.

/** The colours of Bento's frame, each from the page's own. */
const COLORS = {
  "--ink": "--foreground",
  "--ink-2": "--foreground",
  "--muted": "--muted-foreground",
  "--chrome": "--muted",
  "--chrome-2": "--accent",
  "--surface": "--background",
  "--field": "--background",
  "--line": "--border",
  "--accent": "--primary",
  "--accent-ink": "--primary",
  "--accent-on": "--primary-foreground",
} as const;

/** What this page's own row does already: the title, saving, language, showing the deck. */
const OURS = [
  ".ed-logo",
  ".ed-title",
  ".ed-filechip",
  ".ed-group-right",
  ".ed-present-pill",
  "#bento-splash",
  ".ed-recover:has(> span:first-child + button.ed-btn-primary:last-child)",
  // The same again where its bar has folded them into a menu.
  ".ed-menu > .ed-btn-help",
  ".ed-menu > [data-phone-saveas]",
  ".ed-menu > .ed-dropdown",
  '.ed-menu > .ed-btn[title*="PDF"]',
  // The columns open by name: the settings from the row, the slides from the bar.
  ".ed-panel-toggle",
];

/** What Bento's own save menu calls the entries this page's File menu presses there. */
export const ENTRIES = {
  images: { en: "Export slides as images…", zh: "将幻灯片导出为图片…" },
  json: { en: "Replace from JSON…", zh: "从 JSON 替换…" },
};

const FRAME =
  ".ed-topbar, .ed-sidebar > .ed-btn, .ed-props, .ed-zoombar, .ed-menu, .ed-ctxmenu, .bkd-card, .ed-about";

const LAYOUT = `
  html ${OURS.join(", html ")} { display: none; }
  .ed-topbar.ed-topbar { padding: 4px 8px; }
  .ed-topbar .ed-phone-tools { justify-content: start; }
  .ed-topbar .ed-phone-tools > .ed-btn { display: inline-flex; }
  .ed-topbar.ed-topbar .ed-phone-tools > .ed-btn > span { display: inline; }
  /* ui-allow has-around: Bento says only on the column itself that it is open, and no text arrives here */
  .ed-root:has(.ed-sidebar:not(.ed-collapsed)) .ed-phone-tools > .ed-btn { background: var(--chrome-2); }
  .ed-canvas-wrap.ed-canvas-wrap { background: var(--chrome); }
  .ed-main .ed-sidebar, .ed-main .ed-props { background: var(--surface); }
  /* Bento keeps a deck's properties at the end of the window about itself: here they stand alone. */
  .ed-about-overlay[data-only] .ed-about > :not(.ed-about-meta-wrap, [data-done]) { display: none; }
  .ed-about.ed-about .ed-btn-primary { background: var(--accent); color: var(--accent-on); }
  .bkd-card.bkd-card select { width: auto; max-width: 70%; padding-inline-end: 24px; }
  .bkd-card .ed-btn.ed-primary { background: var(--accent); color: var(--accent-on); }
  .ed-props.ed-props input { accent-color: var(--accent); }
  /* A column stands beside the slide, never over it, and one at a time where there is little room. */
  @media (max-width: 700px) {
    .ed-main .ed-sidebar, .ed-main .ed-props { position: static; box-shadow: none; }
    /* ui-allow has-around: Bento says only on the column itself that it is open, and no text arrives here */
    .ed-root:has(.ed-props:not(.ed-collapsed)) :is(.ed-sidebar, .ed-phone-tools > .ed-btn) { display: none; }
  }
  @media (max-width: 500px) {
    .ed-main { flex-direction: column; }
    .ed-main .ed-resizer { display: none; }
    .ed-main .ed-sidebar, .ed-main .ed-props { width: 100%; height: 40%; border: 0; }
    .ed-main .ed-sidebar.ed-collapsed, .ed-main .ed-props.ed-collapsed { height: 0; padding-block: 0; }
    .ed-main .ed-props { border-block-start: 1px solid var(--line); }
  }
`;

export interface EditorLook {
  css: string;
  theme: "light" | "dark";
}

/** The page's look at this moment, as the editor's frame takes it. */
export function editorLook(): EditorLook {
  const page = getComputedStyle(document.body);
  const colors = Object.entries(COLORS)
    .map(([theirs, ours]) => `${theirs}: ${page.getPropertyValue(ours)};`)
    .join(" ");
  return {
    // ui-allow fixed-font: the font is the page's own, read at this moment for the frame
    css: `:root:root[data-theme] { ${colors} } ${FRAME} { font-family: ${page.fontFamily}; } ${LAYOUT}`,
    theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
  };
}

/** Calls `hear` when the app changes this page's look. */
export function onLookChange(hear: () => void): () => void {
  const changes = new MutationObserver(hear);
  changes.observe(document.documentElement, { attributeFilter: ["class", "style"] });
  return () => changes.disconnect();
}
