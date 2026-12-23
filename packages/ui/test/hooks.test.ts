/**
 * The closed list of style hooks (K-redesign §1.2, Appendices A and B).
 *
 * A hook is a class a component opts into and each theme's CSS gives meaning to. The list is
 * closed so that no theme grows a costume one class at a time: the W0 drafts had eleven hooks, and
 * five of them (a gradient wash, a column grid, a dot matrix, corner ticks, radius that eases on
 * hover, mono button labels) were decoration with no job. `src/hooks.ts` exports the six that
 * remained, the seventh added with the theme identities — `ui-shell`, the app window, the one
 * place a theme may lay a colour field (user decision, 2026-09-19) — the three structure hooks
 * that let the themes differ in organisation rather than in colour alone: `ui-icon-decor` (an icon
 * a theme may recolour or drop), `ui-tree` (rows that nest, which Console joins with connector
 * rules) and `ui-field` (a labelled control row, which Console sets as a table row) — and the
 * eleventh, `ui-activity` (a step of the agent's work: Frost sweeps a highlight across its label,
 * Console renders a transcript; user decision, 2026-09-29), the twelfth and thirteenth,
 * `ui-notice` and `ui-chart` (notices and charts that differ per theme; the same day), the
 * fourteenth, `ui-scrim` (the dimmed backdrop behind a dialog; 2026-09-30),
 * the fifteenth, `ui-stream` (an assistant reply as it arrives: Frost's soft veil, Console's
 * block cursor; the same day), the sixteenth, `ui-glyph` (an icon drawn in every theme's
 * style, of which the theme's CSS shows its own), the seventeenth, `ui-widget` (a reply's
 * glanceable reading — weather, a clock, a countdown, metrics; 2026-10-04), the eighteenth,
 * `ui-edge` (the edge of what a person presses, types into or wrote, which Doodle draws with a
 * pen; 2026-11-04), the nineteenth to twenty-third, the section hooks `ui-start`,
 * `ui-library`, `ui-ledger`, `ui-empty` and `ui-run` (a section a pack may dress as a whole: the
 * start page, the model library, a ledger of figures, an empty state, the run indicator;
 * 2026-11-05), the twenty-fourth, `ui-avatar` (an Agent's default avatar, the mascot drawn in
 * every theme's style; 2026-11-04), the twenty-fifth, `ui-showcase` (the plugin market's
 * covers, cover cards, selected carousel and product hero, which a pack may draw its own
 * boxes on; 2026-11-17), the twenty-sixth and twenty-seventh, `ui-segmented` (the segmented
 * control) and `ui-action` (the primary action that heads a navigation list), which let a pack
 * draw Material 3's button group and FAB (2026-11-17), and the twenty-eighth, `ui-waiting` (the
 * one waiting state, which shows only once a wait is slow; 2026-11-19). This suite holds the
 * source to it:
 *
 * - no `ui-*` class in markup, and no `.ui-*` selector in a stylesheet, outside the list — in the
 *   package, the web app and the gallery;
 * - each hook applied only inside the components Appendix B names as its hosts: glass only on
 *   transient layers, the eyebrow only as a group label, the display face only on a page title,
 *   the shell only on an app-window frame, the tree only on a nesting list. A host is the nearest
 *   enclosing PascalCase function, so a stand-in in `screens/` or `modules/` carries the name of
 *   the component it imitates. The decorative-icon hook is applied through the icon renderers
 *   (`GlyphIcon`, `Glyph`), which write the class when a call site passes `decor`; the guard
 *   therefore reads `decor` on the call site and holds its enclosing component to the list, so
 *   the renderer being a host loosens nothing;
 * - the markup the recipes select on: `.ui-live` names its signal in `data-live`, `.ui-display`
 *   sits on an h1, a `.ui-glass` that names its anatomy names `tile` or `navigation`, `.ui-frame`'s slots are `head`, `body`, `foot` or `pane`, `.ui-shell`'s are
 *   `nav`, `main`, `dock` or `band` (the desktop window's title band), `.ui-field`'s are `label`, `control` or `hint`, a tree row's
 *   `data-depth` is a digit 0–8 and its `data-last` is `"true"`, a decorative icon's
 *   `data-role` is one of the four the recipes tint apart, `.ui-activity` names its kind
 *   (`thinking` / `tool` / `event`), its state (`running` / `done` / `error`) and its slots
 *   (`label`, `detail`, `progress`), `.ui-notice` its tone (the five) and its slots (`lead`, `icon`,
 *   `title`, `body`, `actions`), `.ui-stream` its state (`streaming` / `done`) and its one slot
 *   (`caret`), `.ui-widget` its kind (the six widgets) and its slots (`head`, `body`, `foot`),
 *   a chart's parts are the seven the recipes style and a legend's swatch, and a glyph's the one
 *   (`duo`), wherever a `data-part` is written, and a drawing's sets are the ones a recipe shows
 *   (a glyph's `line`, `octicons` and `pixel`, the spinner's `arc` and `scribble`, an empty
 *   state's art's `line` and `doodle`), wherever a `data-set` is written; a fold's phase, which
 *   the foundation's layout motion turns into a track, is one of the three it knows (`open`,
 *   `closing`, `settled`) wherever a `data-fold` is written; the run indicator's state is
 *   `running`, an empty state's form `page` or `slot`, and a wait's state `pending` or `shown`
 *   and its form `rows`, `page` or `custom`; a showcase host names its root part (`card`,
 *   `cover`, `carousel`, `product-hero`), and the family's other parts are the ones its anatomy
 *   lists, wherever a `data-part` is written.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HOOKS } from "../src/hooks";
import {
  NAMED_ICON_COMPONENTS,
  analyzeFile,
  matchesPolicyPath,
  scanSourceRoots,
  unscannedRoots,
} from "../src/testing";
import type { ClassToken, FileAnalysis, JsxElementInfo, SourceFile } from "../src/testing";
import { REPO_ROOT, SRC_DIR, WEB_DIR } from "./helpers/paths";

/**
 * Appendix B: the components that may apply each hook — the web app's own components, which the
 * gallery frames as they are (the package itself renders none). Keyed by `HOOKS`, so the compiler
 * asks for an entry for every hook. A component is listed only while it exists: the last test
 * below fails on a host no scanned file declares.
 *
 * Glass is for the layers that float over the page (the composer card and its slash list, dialogs,
 * menus, popovers, tooltips, the floating launcher) and for a plugin or skill tile; the eyebrow and display rungs for the
 * sidebar's list label and the page titles; live marks for the spinner, a pulsing state dot, the
 * step under way in a machine job's stepper and the caret of a reply still streaming in; frames for the
 * transcript's cards, the code block, the page's cards and a table that is its own box; the shell
 * for the app window; a decorative icon for the rows and headers whose label already says what the
 * icon says (a nav row's glyph in the sidebar or a rail, a group header's, a menu row's glyph, a
 * tab, an empty state, a dialog fact's label) — a session row is not a host, its avatar and marks
 * carry information; a tree for a file tree and the rows under an activity card's head; a field
 * for a settings row;
 * activity for the transcript's work in progress and the harness's events — the activity card's
 * head, its rows (a thinking step, a tool call, a compaction's section, an MCP server) and the
 * one-line note.
 */
const HOSTS: Readonly<Record<(typeof HOOKS)[number], readonly string[]>> = {
  // The composer's card and the slash list that opens over it (W6) float with the menus.
  "ui-glass": [
    "ComposerCard",
    // A separate wallpaper backdrop keeps filtering off the navigation column.
    "NavigationBackdrop",
    // The public-site header floats above scrolling content; site.css fixes its appearance.
    "SiteHeader",
    "SlashMenu",
    "Modal",
    "DialogContent",
    "Dropdown",
    "Select",
    "OptionMenu",
    "InfoPopover",
    // A date or time picker's panel (2026-11-12): a popover dialog over the page.
    "PickerPanel",
    "Tooltip",
    "TooltipLayer",
    "TooltipPanel",
    // The floating launcher (W7): its ball and caption, and the fan's entries, float over the
    // conversation with content moving underneath.
    "LauncherBall",
    "LauncherFan",
    // The same ball floating over a page (FloatingBall): the × that tucks it away, and the
    // handle it leaves on the edge, on the ball's glass.
    "LauncherDismiss",
    "LauncherEdgeHandle",
    // A plugin or skill tile (`data-glass="tile"`): the one glass that does not float.
    "SkillTile",
  ],
  // `Text` carries it for its eyebrow role (W7), the one door a group label takes in new code —
  // the sidebar's list label among them (W7). The public sites' group labels (an article's
  // contents, the docs sidebar's sections) carry it too; site-content.css fixes their look.
  "ui-eyebrow": ["GroupHeader", "PagedDialog", "Text", "SiteToc", "SiteSidebarNav"],
  // The page titles are `PageHeader`'s; the draft view's hero writes its own.
  "ui-display": ["Heading", "PageHeader", "EmptyState", "DraftView"],
  // The App Center's install ring turns with the spinner's motion, so it is the spinner's host too.
  // A staged bar's current stage pulses as the progress bar's indeterminate mark does.
  "ui-live": [
    "Spinner",
    "InstallRing",
    "Dot",
    "MachineStepper",
    "ProgressBar",
    "StagedProgress",
    "StreamingCaret",
  ],
  // The transcript's cards (the tool call, the activity card — the work group and the harness's
  // events — the changes card at a Task's foot, and the one-line note) and the code block, and the
  // page-level boxes (W4): the card and a table that is its own box.
  "ui-frame": [
    "ToolCallCard",
    "ActivityGroup",
    "ChangesCard",
    "TranscriptNote",
    "CodeBlock",
    "Card",
    "Table",
  ],
  // The page tab bar, and a dock's tab strip (W7).
  "ui-underline-nav": ["Tabs", "TabsList", "DockTabs"],
  // The app window (W7: the package's shell; the web's layout route renders it).
  "ui-shell": ["AppShell"],
  "ui-icon-decor": [
    "GlyphIcon",
    "NavRow",
    "SettingsDialog",
    "MenuItem",
    "GroupHeader",
    "Tabs",
    "EmptyState",
    // A Machine dialog fact's label (2026-10-10): its glyph says what the label's words say.
    "FactLabel",
    // A machine card's line saying why Use waits (2026-10-11; the Machine dialog's verb lines it
    // replaces said their reasons the same way): its mark says the line is a reason, which the
    // words say.
    "UseWaits",
  ],
  "ui-tree": ["FileTree", "ActivityGroup"],
  "ui-field": ["Field", "PrefRow", "SettingRow"],
  // The activity family: the card, the row (a tool call's included) and the one-line note.
  "ui-activity": ["ActivityGroup", "DisclosureRow", "TranscriptNote"],
  // The Web App's notices (2026-09-29): the toast, and the one shared strip every inline notice
  // renders through. The charts: the plot frame (its children — the trend, requests, token-bar
  // and score charts — carry parts, not the hook), the token donut, the sparkline and the ring.
  "ui-notice": ["Toaster", "NoticeStrip"],
  // The Trace timeline draws its lanes and spans as HTML (`grid` on a lane track, `bar` on a
  // span with a 1-based `data-series`), so the chart recipes carry HTML spellings beside the
  // SVG ones. The basic charts drawn from data (2026-10-19): the line chart's bare frame, the pie
  // and the scatter plot draw their own svg, and the horizontal bar chart is HTML rows of tracks
  // and bars, like the timeline's lanes. A weather widget's next hours, once a line chart of
  // their own (2026-10-04), are the line chart's bare frame. The usage bar (2026-11-19) is one
  // HTML track of stacked bars, like a horizontal bar chart's row.
  "ui-chart": [
    "ChartFrame",
    "TokenDonut",
    "Sparkline",
    "Ring",
    "TimelineChart",
    "LineChart",
    "HBarChart",
    "PieChart",
    "ScatterChart",
    "UsageBar",
  ],
  // The dimmed backdrop (2026-09-30): a sibling behind a sheet, a drawer or a picker's phone
  // sheet, or the full-viewport overlay a modal, the command palette, the harness overlay and
  // the lightbox sit in.
  "ui-scrim": [
    "Modal",
    "DialogContent",
    "Sheet",
    "Drawer",
    "CommandPalette",
    "HarnessHistoryOverlay",
    "Lightbox",
    "PickerPanel",
  ],
  // Text as it arrives (2026-09-30): the one streaming body (2026-10-03) — the reply through
  // AssistantText, a thinking row's text, a compaction's summary and a tool call's output.
  "ui-stream": ["StreamText"],
  // An icon in every theme's style: the two icon renderers, a registry glyph's and a mark's.
  "ui-glyph": ["GlyphIcon", "GlyphMark"],
  // A reply's widgets (2026-10-04): the one surface the weather, clock, countdown and metrics
  // blocks render on, and the chart and resources blocks (2026-10-19).
  "ui-widget": ["WidgetSurface"],
  // A Floe reply's blocks (2026-12-22): the one plate every one of them sits on.
  "ui-floe": ["Plate"],
  // The edge of what a person presses, types into or wrote (2026-11-04): a button with a fill or
  // a line, the text fields and select triggers on the shared control look, a checkbox's box and
  // a radio's disc, native and drawn, a switch's track, the start page's Agent and Workspace
  // pickers, and the person's own message bubble.
  "ui-edge": [
    "Button",
    "Input",
    "Textarea",
    "Select",
    "OptionMenu",
    "SearchInput",
    "FormPickerTrigger",
    // A date or time picker's field (2026-11-12), on the shared control look.
    "PickerTrigger",
    "Checkbox",
    "CheckboxBox",
    "Radio",
    "RadioDisc",
    "Switch",
    "MessageBubble",
    "AgentSelect",
    "WorkspaceSelect",
  ],
  // The section hooks (2026-11-05): the start page, the model library, a ledger of figures (the
  // usage summary card, the company KPI tile), an empty state and the chat toolbar's run
  // indicator.
  "ui-start": ["StartDashboard"],
  "ui-library": ["ModelsPage"],
  "ui-ledger": ["SummaryCard", "StatTile"],
  "ui-empty": ["EmptyState"],
  "ui-run": ["RunStatus"],
  // An Agent's default avatar in every theme's style (2026-11-04): the one avatar component.
  "ui-avatar": ["AgentAvatar"],
  // The plugin market's showcase (2026-11-17): a cover, a cover card, the selected carousel and a
  // product page's hero, in the Web App and on the public sites.
  "ui-showcase": ["Cover", "CoverCard", "ShowcaseCarousel", "ProductHero"],
  // The segmented control, and the primary action that heads a navigation list, on the pinned
  // sidebar and on the folded rail (2026-11-17).
  "ui-segmented": ["Segmented"],
  "ui-action": ["NavRow", "RailItem"],
  // The one waiting state (2026-11-19).
  "ui-waiting": ["Waiting"],
};

/** CSS keywords that start with `ui-` and are not classes. */
const NOT_HOOKS = new Set(["ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded"]);

const FRAME_SLOTS = new Set(["head", "body", "foot", "pane"]);
const SHELL_SLOTS = new Set(["nav", "main", "dock", "band"]);
const FIELD_SLOTS = new Set(["label", "control", "hint"]);
const LIVE_SIGNALS = new Set(["dot", "caret", "spinner", "bar"]);
const ICON_ROLES = new Set(["nav", "group", "menu", "empty"]);
const ACTIVITY_KINDS = new Set(["thinking", "tool", "event"]);
const ACTIVITY_STATES = new Set(["running", "done", "error"]);
const ACTIVITY_SLOTS = new Set(["label", "detail", "progress", "mark", "toggle", "toggle-end"]);
const NOTICE_TONES = new Set(["info", "success", "warning", "danger", "neutral"]);
const NOTICE_SLOTS = new Set(["lead", "icon", "title", "body", "actions"]);
const STREAM_STATES = new Set(["streaming", "done"]);
const STREAM_SLOTS = new Set(["caret"]);
const WIDGET_KINDS = new Set(["weather", "clock", "countdown", "metrics", "chart", "resources"]);
const WIDGET_SLOTS = new Set(["head", "body", "foot"]);
const RUN_STATES = new Set(["running"]);
const EMPTY_FORMS = new Set(["page", "slot"]);
const WAITING_STATES = new Set(["pending", "shown"]);
const WAITING_FORMS = new Set(["rows", "page", "custom"]);
/** Glass apart from a floating layer: a plugin tile or the navigation wallpaper backdrop. */
const GLASS_KINDS = new Set(["tile", "navigation"]);
/** A chart's parts, wherever a chart's children are written (a mark component draws into the frame's svg). */
const CHART_PARTS = new Set(["grid", "axis", "series", "area", "bar", "point", "label", "swatch"]);
/** A glyph's one part (the duotone body under its line drawing), and its three sets. */
const GLYPH_PARTS = new Set(["duo"]);
/** The parts a showcase host's root names itself by. */
const SHOWCASE_ROOTS = new Set(["card", "cover", "carousel", "product-hero"]);
/**
 * The showcase family's anatomy: the hosts' roots, a drawn cover's art and its tile, a screenshot
 * cover's picture, and the product page's parts beside the hero.
 */
const SHOWCASE_PARTS = new Set([
  ...SHOWCASE_ROOTS,
  "art",
  "tile",
  "shot",
  "gallery",
  "section",
  "parts",
  "prompt",
  "columns",
  "facts",
]);
/**
 * The sets a drawing made in every style at once is drawn in: a glyph's three, the spinner's
 * arc and scribble, and an empty state's art in the line set and as a doodle.
 */
const DRAWING_SETS = new Set(["line", "octicons", "pixel", "arc", "scribble", "doodle"]);
/** A fold's phases, the three the foundation's `[data-layout-motion][data-fold]` rules read. */
const FOLD_PHASES = new Set(["open", "closing", "settled"]);
/** The icon renderers: a `decor` prop on one of these is the decorative-icon hook applied. */
const ICON_RENDERERS = new Set(["GlyphIcon"]);
/** A tree row's depth: the eight levels the recipes spell out, and the roots. */
const TREE_DEPTH = /^[0-8]$/;

/** Not UI: the test machinery spells the patterns the checks look for, and hooks.ts is the list. */
const NOT_UI = ["testing/", "hooks.ts"];

const GALLERY_DIR = join(REPO_ROOT, "packages", "ui-gallery", "src");
const LIBRARIES_DIR = join(REPO_ROOT, "library");
const ROOTS = {
  ui: SRC_DIR,
  web: join(WEB_DIR, "src"),
  ...(existsSync(GALLERY_DIR) ? { gallery: GALLERY_DIR } : {}),
  // The domain packages' web halves render with the same hooks as the app (they moved here from
  // packages/web/src), so the guards read them too, under their library's name.
  ...Object.fromEntries(
    existsSync(LIBRARIES_DIR)
      ? readdirSync(LIBRARIES_DIR, { withFileTypes: true })
          .filter(
            (entry) =>
              entry.isDirectory() && existsSync(join(LIBRARIES_DIR, entry.name, "src", "web")),
          )
          .map((entry) => [`library-${entry.name}`, join(LIBRARIES_DIR, entry.name, "src", "web")])
      : [],
  ),
};
const SCAN = scanSourceRoots(ROOTS, { repoRoot: REPO_ROOT });
const filesOf = (root: string) =>
  SCAN.files.filter((f) => f.root === root && !(root === "ui" && matchesPolicyPath(f.rel, NOT_UI)));

/** Every `ui-*` class token in markup and every `.ui-*` class in a selector, with where it is. */
function hookNames(file: SourceFile): { name: string; line: number }[] {
  const analysis = analyzeFile(file);
  if (analysis.surface === "stylesheet") {
    return analysis.cssRules.flatMap((rule) =>
      [...[...rule.parents, rule.selector].join(" ").matchAll(/\.(ui-[a-z][\w-]*)/g)].map((m) => ({
        name: m[1]!,
        line: rule.line,
      })),
    );
  }
  return analysis.tokens
    .filter((t) => t.utility.startsWith("ui-") && !NOT_HOOKS.has(t.utility))
    .map((t) => ({ name: t.utility, line: t.line }));
}

/** The innermost component a token was written in, or null at module level. */
function componentOf(analysis: FileAnalysis, token: ClassToken): string | null {
  const owners = analysis.components.filter((c) => c.classes.includes(token));
  owners.sort((a, b) => a.classes.length - b.classes.length);
  return owners[0]?.name ?? null;
}

/** The literal `data-slot` values of an element's direct children, with the child. */
function childSlots(element: JsxElementInfo): { slot: string; child: JsxElementInfo }[] {
  return element.children.flatMap((child) => {
    if (child.kind !== "element") return [];
    const slot = child.element.attributes.get("data-slot");
    return typeof slot === "string" ? [{ slot, child: child.element }] : [];
  });
}

describe("style hooks", () => {
  const hooks = new Set<string>(HOOKS);

  it("scans the package and the web app", () => {
    expect(unscannedRoots(SCAN)).toEqual([]);
  });

  for (const root of Object.keys(ROOTS)) {
    it(`are the only ui-* classes and selectors in ${root}`, () => {
      const strays = filesOf(root).flatMap((file) =>
        hookNames(file)
          .filter((found) => !hooks.has(found.name))
          .map((found) => `${file.id}:${found.line} ${found.name}`),
      );
      expect(
        strays,
        "A ui-* class outside src/hooks.ts is a hook no theme has agreed to — the deleted ones " +
          "(wash, grid, grid-dots, ticks, pill-hover, button) were decoration; use tokens instead.",
      ).toEqual([]);
    });
  }
  if (!existsSync(GALLERY_DIR)) {
    it.skip("in the gallery — PENDING: packages/ui-gallery does not exist on this branch (#764)", () => {});
  }

  // Hooks are applied in markup; a .ts module that names one (a catalog entry) is data, not a host.
  // The web app is where the hosts live now, so its markup is checked alongside the package's —
  // and the domain packages' web halves, which render with the same hooks from their libraries.
  // The gallery only frames the app's real components (it names HooksBoard and the boards' own
  // hosts in its exhibits), so its markup stays out of the host checks.
  const markup = [
    ...Object.keys(ROOTS)
      .filter((root) => root !== "gallery")
      .flatMap((root) => filesOf(root)),
  ].filter((f) => f.name.endsWith(".tsx"));

  it("find markup to check", () => {
    expect(markup.length).toBeGreaterThan(0);
  });

  it("are applied by their hosts only (Appendix B)", () => {
    const misplaced = markup.flatMap((file) => {
      const analysis = analyzeFile(file);
      const byClass = analysis.tokens
        .filter((t) => hooks.has(t.utility))
        .flatMap((t) => {
          const component = componentOf(analysis, t);
          return component !== null &&
            HOSTS[t.utility as (typeof HOOKS)[number]].includes(component)
            ? []
            : [`${file.id}:${t.line} ${t.utility} in ${component ?? "module scope"}`];
        });
      // The icon renderers write `ui-icon-decor` for a call site that passes `decor`, so the
      // call site is where the hook is applied: its enclosing component must be a host.
      const byProp = analysis.elements
        .filter(
          (e) =>
            (ICON_RENDERERS.has(e.tag) ||
              NAMED_ICON_COMPONENTS.has(e.tag) ||
              /^\w+Icon$/.test(e.tag)) &&
            e.attributes.has("decor"),
        )
        .flatMap((e) =>
          e.component !== null && HOSTS["ui-icon-decor"].includes(e.component)
            ? []
            : [`${file.id}:${e.line} decor on <${e.tag}> in ${e.component ?? "module scope"}`],
        );
      return [...byClass, ...byProp];
    });
    expect(
      misplaced,
      "Each hook belongs to the components K-redesign Appendix B names (see HOSTS). A stand-in " +
        "takes the name of the component it imitates; anything else uses tokens, not the hook.",
    ).toEqual([]);
  });

  it("carry the markup their recipes select on", () => {
    const broken = markup.flatMap((file) =>
      analyzeFile(file).elements.flatMap((element) => {
        const names = new Set(element.classes.map((t) => t.utility));
        const at = `${file.id}:${element.line} <${element.tag}>`;
        const problems: string[] = [];
        const live = element.attributes.get("data-live");
        if (names.has("ui-live") && live !== null && !LIVE_SIGNALS.has(String(live))) {
          problems.push(
            `${at} .ui-live needs data-live="dot|caret|spinner|bar", has ${String(live)}`,
          );
        }
        const level = element.attributes.get("aria-level");
        if (names.has("ui-display") && element.intrinsic && element.tag !== "h1" && level !== "1") {
          problems.push(`${at} .ui-display belongs on an h1`);
        }
        const glass = element.attributes.get("data-glass");
        if (names.has("ui-glass") && typeof glass === "string" && !GLASS_KINDS.has(glass)) {
          problems.push(`${at} .ui-glass data-glass="${glass}" is not tile or navigation`);
        }
        if (names.has("ui-frame")) {
          for (const { slot } of childSlots(element)) {
            if (!FRAME_SLOTS.has(slot)) {
              problems.push(`${at} .ui-frame slot "${slot}" is not head, body, foot or pane`);
            }
          }
        }
        if (names.has("ui-widget")) {
          const widget = element.attributes.get("data-widget");
          if (typeof widget === "string" && !WIDGET_KINDS.has(widget)) {
            problems.push(
              `${at} .ui-widget data-widget="${widget}" is not weather|clock|countdown|metrics|chart|resources`,
            );
          }
          for (const { slot } of childSlots(element)) {
            if (!WIDGET_SLOTS.has(slot)) {
              problems.push(`${at} .ui-widget slot "${slot}" is not head, body or foot`);
            }
          }
        }
        if (names.has("ui-shell")) {
          for (const { slot } of childSlots(element)) {
            if (!SHELL_SLOTS.has(slot)) {
              problems.push(`${at} .ui-shell slot "${slot}" is not nav, main, dock or band`);
            }
          }
        }
        if (names.has("ui-field")) {
          for (const { slot } of childSlots(element)) {
            if (!FIELD_SLOTS.has(slot)) {
              problems.push(`${at} .ui-field slot "${slot}" is not label, control or hint`);
            }
          }
        }
        const role = element.attributes.get("data-role");
        if (names.has("ui-icon-decor") && typeof role === "string" && !ICON_ROLES.has(role)) {
          problems.push(`${at} .ui-icon-decor data-role="${role}" is not nav|group|menu|empty`);
        }
        // An activity row names its kind and its state as literals the recipes select on; a
        // slot is a literal too, and only the three the recipes style (the slots are found
        // anywhere inside the row, so every literal `data-slot` under it is checked by name).
        if (names.has("ui-activity")) {
          const kind = element.attributes.get("data-kind");
          if (kind !== null && (typeof kind !== "string" || !ACTIVITY_KINDS.has(kind))) {
            problems.push(
              `${at} .ui-activity needs data-kind="thinking|tool|event", has ${String(kind)}`,
            );
          }
          const state = element.attributes.get("data-state");
          if (state !== null && (typeof state !== "string" || !ACTIVITY_STATES.has(state))) {
            problems.push(
              `${at} .ui-activity needs data-state="running|done|error", has ${String(state)}`,
            );
          }
          for (const { slot } of childSlots(element)) {
            if (!ACTIVITY_SLOTS.has(slot)) {
              problems.push(
                `${at} .ui-activity slot "${slot}" is not label, detail, progress, mark, toggle or toggle-end`,
              );
            }
          }
        }
        // A notice names its tone as a literal the recipes select on, and its slots are the five.
        if (names.has("ui-notice")) {
          const tone = element.attributes.get("data-tone");
          if (tone !== null && (typeof tone !== "string" || !NOTICE_TONES.has(tone))) {
            problems.push(
              `${at} .ui-notice needs data-tone="info|success|warning|danger|neutral", has ${String(tone)}`,
            );
          }
          for (const { slot } of childSlots(element)) {
            if (!NOTICE_SLOTS.has(slot)) {
              problems.push(`${at} .ui-notice slot "${slot}" is not icon, title, body or actions`);
            }
          }
        }
        // A streaming reply names its state, as a literal the recipes select on or an
        // expression; its one direct-child slot is the stream's edge, the caret (Frost's veil
        // stops there, Console's cursor is drawn on it).
        if (names.has("ui-stream")) {
          const state = element.attributes.get("data-state");
          if (state !== null && (typeof state !== "string" || !STREAM_STATES.has(state))) {
            problems.push(
              `${at} .ui-stream needs data-state="streaming|done", has ${String(state)}`,
            );
          }
          for (const { slot } of childSlots(element)) {
            if (!STREAM_SLOTS.has(slot)) {
              problems.push(`${at} .ui-stream slot "${slot}" is not caret`);
            }
          }
        }
        // A chart's parts are written wherever a mark is drawn, inside the frame's svg or by a
        // component that renders into it, and the showcase family's wherever its modules draw
        // them: every literal `data-part` is one the recipes style.
        const part = element.attributes.get("data-part");
        if (
          typeof part === "string" &&
          !CHART_PARTS.has(part) &&
          !GLYPH_PARTS.has(part) &&
          !SHOWCASE_PARTS.has(part)
        ) {
          problems.push(
            `${at} data-part="${part}" is not a chart's part (grid|axis|series|area|bar|point|label|swatch), duo, or a showcase part (${[...SHOWCASE_PARTS].join("|")})`,
          );
        }
        // A showcase host's root says which of the family it is, as a literal.
        if (names.has("ui-showcase") && (typeof part !== "string" || !SHOWCASE_ROOTS.has(part))) {
          problems.push(
            `${at} .ui-showcase needs data-part="card|cover|carousel|product-hero", has ${String(part)}`,
          );
        }
        const set = element.attributes.get("data-set");
        if (typeof set === "string" && !DRAWING_SETS.has(set)) {
          problems.push(`${at} data-set="${set}" is not line|octicons|pixel|arc|scribble|doodle`);
        }
        // A section names its state or form as a literal the recipes select on, or an expression.
        const runState = element.attributes.get("data-state");
        if (names.has("ui-run") && typeof runState === "string" && !RUN_STATES.has(runState)) {
          problems.push(`${at} .ui-run data-state="${runState}" is not running`);
        }
        const form = element.attributes.get("data-form");
        if (names.has("ui-empty") && typeof form === "string" && !EMPTY_FORMS.has(form)) {
          problems.push(`${at} .ui-empty data-form="${form}" is not page or slot`);
        }
        if (
          names.has("ui-waiting") &&
          typeof runState === "string" &&
          !WAITING_STATES.has(runState)
        ) {
          problems.push(`${at} .ui-waiting data-state="${runState}" is not pending or shown`);
        }
        if (names.has("ui-waiting") && typeof form === "string" && !WAITING_FORMS.has(form)) {
          problems.push(`${at} .ui-waiting data-form="${form}" is not rows, page or custom`);
        }
        const fold = element.attributes.get("data-fold");
        if (typeof fold === "string" && !FOLD_PHASES.has(fold)) {
          problems.push(`${at} data-fold="${fold}" is not open|closing|settled`);
        }
        // Tree rows are written by the host, wherever it renders them: every literal depth and
        // last mark in the package must be what the recipes select on.
        const depth = element.attributes.get("data-depth");
        if (typeof depth === "string" && !TREE_DEPTH.test(depth)) {
          problems.push(`${at} data-depth="${depth}" is not a level from 0 to 8`);
        }
        const last = element.attributes.get("data-last");
        if (typeof last === "string" && last !== "true") {
          problems.push(`${at} data-last="${last}" — the last row of a level carries "true"`);
        }
        const branch = element.attributes.get("data-branch");
        if (branch !== undefined && branch !== true && branch !== null && branch !== "true") {
          problems.push(`${at} data-branch="${String(branch)}" — a branch carries the bare flag`);
        }
        if (branch !== undefined && depth === undefined) {
          problems.push(`${at} a branch carries the data-depth of the rows it holds`);
        }
        return problems;
      }),
    );
    expect(broken).toEqual([]);
  });

  it("name only hosts that exist", () => {
    const declared = new Set(
      markup.flatMap((file) => analyzeFile(file).components.map((c) => c.name)),
    );
    const missing = Object.entries(HOSTS).flatMap(([hook, hosts]) =>
      hosts.filter((host) => !declared.has(host)).map((host) => `${hook}: ${host}`),
    );
    expect(missing, "A host no scanned file declares is a stale entry: remove it.").toEqual([]);
  });
});

describe("the hook checks, on known shapes", () => {
  const file = (rel: string, text: string): SourceFile => ({
    root: "ui",
    rel,
    id: `packages/ui/src/${rel}`,
    path: `/virtual/${rel}`,
    name: rel.slice(rel.lastIndexOf("/") + 1),
    text,
  });

  it("find hook classes in markup and selectors, and nothing that only looks like one", () => {
    expect(
      hookNames(
        file(
          "a.tsx",
          [
            'const A = () => <div className="ui-wash flex" />;',
            'const font = "ui-monospace, SFMono-Regular";',
            "// a comment naming ui-ticks is not a class",
          ].join("\n"),
        ),
      ).map((f) => f.name),
    ).toEqual(["ui-wash"]);
    expect(
      hookNames(
        file("t.css", "@layer ui-theme {\n  :root .ui-grid.ui-grid-dots { --ui-canvas: #000; }\n}"),
      ).map((f) => f.name),
    ).toEqual(["ui-grid", "ui-grid-dots"]);
  });

  it("name the innermost component a hook is written in", () => {
    const analysis = analyzeFile(
      file(
        "b.tsx",
        [
          "export function Composer() {",
          '  const Card = () => <div className="ui-glass" />;',
          '  return <span className="ui-live" data-live="caret" />;',
          "}",
          'const LOOSE = "ui-frame";',
        ].join("\n"),
      ),
    );
    const named = (hook: string) =>
      componentOf(
        analysis,
        analysis.tokens.find((t) => t.utility === hook)!,
      );
    expect(named("ui-glass")).toBe("Card");
    expect(named("ui-live")).toBe("Composer");
    expect(named("ui-frame")).toBeNull();
  });

  it("read a tree's rows and a field's slots as the recipes do", () => {
    const analysis = analyzeFile(
      file(
        "c.tsx",
        [
          "export function TreePane() {",
          "  return (",
          '    <ul className="ui-tree">',
          '      <li data-depth="0">root</li>',
          '      <div data-branch data-depth="1">',
          '        <li data-depth="1" data-last="true">leaf</li>',
          "      </div>",
          "    </ul>",
          "  );",
          "}",
          "export function Field() {",
          "  return (",
          '    <div className="ui-field">',
          '      <span data-slot="label">Name</span>',
          '      <div data-slot="control" />',
          "    </div>",
          "  );",
          "}",
        ].join("\n"),
      ),
    );
    const tree = analysis.elements.find((e) => e.classes.some((t) => t.utility === "ui-tree"))!;
    expect(childSlots(tree)).toEqual([]);
    const rows = analysis.elements.filter((e) => e.attributes.has("data-depth"));
    const marks = rows.map((e) => [e.attributes.get("data-depth"), e.attributes.get("data-last")]);
    expect(marks).toEqual([
      ["0", undefined],
      ["1", undefined],
      ["1", "true"],
    ]);
    expect(rows[1]!.attributes.get("data-branch")).toBe(true);
    const field = analysis.elements.find((e) => e.classes.some((t) => t.utility === "ui-field"))!;
    expect(childSlots(field).map((s) => s.slot)).toEqual(["label", "control"]);
  });

  it("read a fold's phase as the foundation does: a literal is judged, an expression is not", () => {
    const analysis = analyzeFile(
      file(
        "e.tsx",
        [
          "export function Folds({ phase }: { phase: string }) {",
          "  return (",
          "    <>",
          '      <div data-layout-motion data-fold="closing" />',
          '      <div data-layout-motion data-fold="shut" />',
          "      <div data-layout-motion data-fold={phase} />",
          "    </>",
          "  );",
          "}",
        ].join("\n"),
      ),
    );
    const phases = analysis.elements.map((e) => e.attributes.get("data-fold"));
    expect(phases).toEqual(["closing", "shut", null]);
    expect(phases.filter((p) => typeof p === "string" && !FOLD_PHASES.has(p))).toEqual(["shut"]);
  });

  it("read a stream's state and its caret as the recipes do", () => {
    // The state is usually an expression (the check accepts it and judges only a literal); the
    // caret is a direct child even when it is rendered conditionally.
    const analysis = analyzeFile(
      file(
        "d.tsx",
        [
          "export function AssistantText({ revealing }: { revealing: boolean }) {",
          "  return (",
          '    <div className="ui-stream" data-state={revealing ? "streaming" : "done"}>',
          "      <p>text</p>",
          '      {revealing && <span data-slot="caret" aria-hidden />}',
          "    </div>",
          "  );",
          "}",
        ].join("\n"),
      ),
    );
    const host = analysis.elements.find((e) => e.classes.some((t) => t.utility === "ui-stream"))!;
    expect(host.attributes.get("data-state")).toBeNull();
    expect(childSlots(host).map((s) => s.slot)).toEqual(["caret"]);
  });
});
