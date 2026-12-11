/**
 * The de-slop rules (K-redesign §3) over `packages/web/src`.
 *
 * The same checks the package holds itself to (`packages/ui/src/testing/deslop.ts`, run over
 * `packages/ui/src` by `packages/ui/test/deslop.test.ts`), run over the web app, where the tells
 * K-redesign §1.5 counts still stand: size and transform tweens off their homes, a hover scale,
 * pulses on things that are not live, one-hue notice boxes, 10–11 px text, uppercase
 * micro-titles. Each of those is in {@link ALLOWLIST} — per file, per rule, how many and the wave
 * that removes them — and nothing else may appear. The counts are exact both ways: a new hit fails
 * as new slop, and a hit that goes away fails until its entry shrinks, so the list only tightens and
 * every wave's PR shows its share of it leaving.
 *
 * Only the web root is judged here. A file a wave moves into the package leaves its entries behind
 * (they fail as stale) and is judged by the package suite, which allows nothing — which is how a
 * component is de-slopped when it moves, and not after.
 *
 * Rule 20 (palette classes, `dark:`, hex) is the package's: the web app speaks the palette until
 * each wave moves it to tokens, so here it runs only over the files a wave has already moved
 * ({@link TOKENS_ONLY}), which keeps them there. Rule 22 reads a `PageHeader`, and the one the
 * app renders is the package's (W4), whose suite runs the rule; here it runs only if the web app
 * declares its own.
 */
import { describe, expect, it } from "vitest";
import {
  DESLOP_RULE_NUMBERS,
  DESLOP_RULES,
  PAGE_HEADER_COMPONENTS,
  allowlistProblems,
  analyzeFile,
  deslopHits,
  type DeslopAllowlist,
  type DeslopPolicy,
} from "../../ui/src/testing/deslop";

import { appKeyOf, expectEveryRootScanned, isAppFile, scanSources } from "./helpers/roots";

const SCAN = scanSources();
/** The app's files: its own, and every plugin web half it compiles in (allowlisted nowhere). */
const WEB = SCAN.files.filter(isAppFile);

/**
 * The homes §3 names, as the web app spells them today. It has no Spinner of its own (the
 * package's is the one), the chevron's rotation left with the chevron, the sheet's and the
 * drawer's motion with them (W6), the streaming caret's pulse with the reply body (W6), and the
 * launcher fan's with the launcher (W7).
 */
const POLICY: DeslopPolicy = {
  transformMotion: [],
  entranceMotion: [],
  pulseHomes: ["dot.tsx"],
  spinnerHomes: [],
  tokensOnly: false,
  hexHomes: [],
};

/**
 * What the web app still holds, seeded from K-redesign §1.5, by path under `packages/web/src`:
 * `{ rule: [count, wave] }`. The wave is the one whose PR rewrites those lines — where §1.5 names
 * it (the hover scale → W2's SwatchPicker; one-hue boxes → W4's Notice), that wave; otherwise the
 * wave that moves or rebuilds the file (A-architecture §7: W1 marks and actions, W2 forms, W3
 * overlays, W4 layout, navigation, notices and data display, W5 content, W6 chat, W7 files, shell
 * and dock, W8 charts). `Wn+Wm` splits an entry between two.
 * `W10` is the follow-up sweep of the code that landed on main while the waves were in flight;
 * it also takes rule 24's middle-dot separators, which were counted when the rule arrived.
 */
const ALLOWLIST: DeslopAllowlist = {
  "components/account/app-info-dialog.tsx": { 24: [1, "W10"] },
  "library/agent/src/web/agents/agent-settings-page.tsx": { 24: [3, "W10"] },
  "plugins/browser-automation/src/web/strings.ts": { 24: [6, "W10"] },
  "library/session/src/web/chat/archived-session-stub.tsx": { 24: [1, "W10"] },
  "library/organization/src/web/company/channel-view.tsx": { 24: [1, "W10"] },
  "library/organization/src/web/company/employee-dialogs.tsx": { 24: [1, "W10"] },
  "library/organization/src/web/company/finance-page.tsx": { 24: [1, "W10"] },
  "library/organization/src/web/company/overview-page.tsx": { 24: [1, "W10"] },
  "library/organization/src/web/company/ticket-dialog.tsx": { 24: [3, "W10"] },
  "library/machine/src/web/machine-detail-dialog.tsx": { 24: [1, "W10"] },
  "library/model/src/web/models/group-balance.tsx": { 24: [2, "W10"] },
  "library/model/src/web/models/preset-sync.tsx": { 24: [1, "W10"] },
  "library/setting/src/web/proxy-section.tsx": { 24: [1, "W10"] },
  "library/trace/src/web/traces/trace-panel.tsx": { 24: [2, "W10"] },
  "lib/strings-en.ts": { 24: [25, "W10"] },
  "lib/strings.ts": { 24: [25, "W10"] },
};

/**
 * Web files that are on the tokens, by path under `packages/web/src`: rule 20 holds each to the
 * package's standard — no palette class, no `dark:` variant, no hex — so a file a wave moved off
 * the palette cannot drift back onto it. A file joins when its wave rewrites it. These are W10's,
 * the code that landed on main while the waves were in flight, and the transcript's harness rows
 * (the cards and notes on the work group's anatomy, and the item dispatch around them); the
 * terminal's appearance module is not among them by design, since the terminal resolves its own
 * palette outside the token system, while the key bar that reads it is. A new file written on the
 * tokens joins as it lands (the find bar).
 */
const TOKENS_ONLY: readonly string[] = [
  "components/find/find-bar.tsx",
  "plugins/browser-automation/src/web/browser-section.tsx",
  "plugins/browser-automation/src/web/browser-tab-strip.tsx",
  "plugins/browser-automation/src/web/browser-toolbar.tsx",
  "plugins/browser-automation/src/web/chrome-extension-section.tsx",
  "plugins/browser-automation/src/web/chrome-status-row.tsx",
  "plugins/browser-automation/src/web/chrome-surface.tsx",
  "plugins/browser-automation/src/web/new-tab-page.tsx",
  "plugins/browser-automation/src/web/pairing-dialog.tsx",
  "library/session/src/web/chat/background-done-banner.tsx",
  "library/session/src/web/chat/compaction-banner.tsx",
  "library/session/src/web/chat/compaction-handover.tsx",
  "library/session/src/web/chat/goal-banner.tsx",
  "library/session/src/web/chat/handoff-banner.tsx",
  "library/session/src/web/chat/harness-banner.tsx",
  "library/session/src/web/chat/mcp-connect-banner.tsx",
  "library/session/src/web/chat/message-item.tsx",
  "library/session/src/web/chat/org-trigger-banner.tsx",
  "library/session/src/web/chat/scheduled-banner.tsx",
  "library/session/src/web/chat/skills-banner.tsx",
  "library/session/src/web/chat/step-group.tsx",
  "library/session/src/web/chat/task-stats-line.tsx",
  "library/organization/src/web/company/handbook-page.tsx",
  "library/model/src/web/model-picker/model-picker-modal.tsx",
  "library/setting/src/web/shortcut-recorder.tsx",
  "library/setting/src/web/shortcuts-section.tsx",
  "library/setting/src/web/trace-import-row.tsx",
  "library/terminal/src/web/terminal-keybar.tsx",
  "library/terminal/src/web/terminal-kill-dialog.tsx",
  "library/terminal/src/web/terminal-page.tsx",
  "library/terminal/src/web/terminal-panel.tsx",
  "library/terminal/src/web/terminal-tabs.tsx",
  "library/workspace/src/web/workspace-finder.tsx",
  "library/workspace/src/web/workspace-finder-model.ts",
  "library/workspace/src/web/workspace-select.tsx",
];

const WAVES = /^W(?:1a?|1b|10|[2-9])(?:\+W(?:1a?|1b|10|[2-9]))*$/;
const relOf = appKeyOf;

describe("de-slop rules over packages/web/src", () => {
  it("scans every source root, and every listed file is still in the web app", () => {
    expectEveryRootScanned(SCAN);
    const gone = [...Object.keys(ALLOWLIST), ...TOKENS_ONLY].filter(
      (rel) => !WEB.some((file) => relOf(file.id) === rel),
    );
    expect(
      gone,
      "A listed file that left packages/web/src moved into the package (whose suite allows " +
        "nothing) or was deleted: remove its entry.",
    ).toEqual([]);
  });

  it("names a planned wave in every entry", () => {
    const unplanned = Object.entries(ALLOWLIST).flatMap(([rel, rules]) =>
      Object.entries(rules).flatMap(([rule, entry]) =>
        entry !== undefined && WAVES.test(entry[1]) && entry[0] > 0 ? [] : [`${rel} rule ${rule}`],
      ),
    );
    expect(unplanned).toEqual([]);
  });

  for (const rule of DESLOP_RULE_NUMBERS) {
    const title = `rule ${rule}: ${DESLOP_RULES[rule]}`;
    if (rule === 20) {
      it(`${title} — over the tokens-only files`, () => {
        const files = WEB.filter((file) => TOKENS_ONLY.includes(relOf(file.id)));
        expect(
          deslopHits(files, rule, { ...POLICY, tokensOnly: true }).map(
            (hit) => `${relOf(hit.file)}:${hit.line}  ${hit.found}`,
          ),
          "A tokens-only file spells a palette class, a dark: variant or a hex colour: use the " +
            "package's token classes (bg-surface, text-fg-muted, border-line, …) instead.",
        ).toEqual([]);
      });
      continue;
    }
    if (
      rule === 22 &&
      !WEB.some((file) =>
        analyzeFile(file).components.some((c) => PAGE_HEADER_COMPONENTS.includes(c.name)),
      )
    ) {
      it.skip(`${title} — the PageHeader is the package's, whose suite runs this rule`, () => {});
      continue;
    }
    it(title, () => {
      expect(
        allowlistProblems(deslopHits(WEB, rule, POLICY), rule, ALLOWLIST, (hit) => relOf(hit.file)),
        `K-redesign §3 rule ${rule}: ${DESLOP_RULES[rule]}. Fix a new hit rather than allowlisting ` +
          "it; when a hit goes away, shrink its entry.",
      ).toEqual([]);
    });
  }
});
