/**
 * Round d6 W1 pins, each with the earlier state it must keep:
 *
 * - W1-01: the composer footer takes the transcript's box (MessageStream's frame pads
 *   `px-4 md:px-6`; the kit's dock reserves the scroller's thin scrollbar), so goal bar,
 *   notices and composer share the transcript's centred `max-w-3xl` column.
 * - W1-02: a subagent chip shows the whole child session id, cut in the middle (tail kept) only
 *   when it does not fit; the tooltip carries the full id, the aria-label does not.
 * - W1-03: the session list head is a compact row plus the focus ring's room (`h-8 pt-1`) and the group
 *   heads stick right under it (`top-8`); both keep the `sticky` class, which keeps the sidebar's
 *   top edge solid (d6 K1-01, d5 K1-06).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TRANSCRIPT_COLUMN, TRANSCRIPT_SIDES } from "../chat/body/transcript-parts";
import { GROUP_HEAD_STICKY, LIST_HEAD_STICKY } from "../session-list/sticky-heads";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("composer footer on the transcript's column (W1-01)", () => {
  // The foot is one component now, the home's and every conversation's (E4).
  const body = source("../chat/body/composer-footer.tsx");
  const stream = source("../chat/message-stream.tsx");
  const footer = body.slice(body.indexOf("<PromptInputDock"));
  it("pads like the transcript frame", () => {
    expect(TRANSCRIPT_SIDES).toBe("px-4 md:px-6");
    expect(stream).toMatch(/<MessageScrollerFrame[\s\S]{0,800}className=\{.*: TRANSCRIPT_SIDES\}/);
    expect(footer).toContain("px-4");
    expect(footer).toContain("md:px-6");
    expect(footer).not.toMatch(/\bpx-3\b/);
  });
  it("stands in the kit's dock, on the transcript's column", () => {
    const dock = source("../../../../../packages/kit/src/components/prompt-input.tsx");
    expect(dock).toContain(
      'className="h-0 overflow-y-auto scrollbar-thin scrollbar-gutter-stable"',
    );
    expect(body).toContain('mx-auto max-w-3xl">{children}</div>');
    expect(source("../chat/body/main-chat-body.tsx")).toMatch(/<ComposerFooter[\s>]/);
    expect(source("../chat/start-dashboard.tsx")).toContain("<ComposerFooter>");
    expect(TRANSCRIPT_COLUMN).toMatch(/^mx-auto max-w-3xl /);
    expect(stream).toContain(
      "contentClassName={`${TRANSCRIPT_COLUMN} pb-(--transcript-end,--spacing(7))`}",
    );
  });
});

describe("subagent chip id (W1-02)", () => {
  const chip = source("../chat/subagent-chip.tsx");
  it("shows the whole id with a middle cut, never a fixed slice", () => {
    expect(chip).toContain('<SubagentChipTag className="min-w-0 shrink">');
    expect(chip).toContain('<Truncate position="middle">{sessionId}</Truncate>');
    expect(chip).not.toContain("shortSessionId(");
  });
  it("puts the full id in the tooltip only", () => {
    expect(chip).toContain("`${name} · ${sessionId}`");
    expect(chip).toContain("aria-label={name}");
  });
});

describe("session list head room (W1-03)", () => {
  const header = source("../session-list/main-list-header.tsx");
  it("pairs the head height with the group heads' top", () => {
    // A compact row plus the ring's room: the group rows stick right under it.
    expect(header).toContain('"flex h-8 min-w-0 items-center gap-1 pt-1 pointer-coarse:h-11"');
    expect(GROUP_HEAD_STICKY).toMatch(/(^|\s)top-8 pointer-coarse:top-11(\s|$)/);
  });
  it("keeps both heads sticky (the sidebar's solid top edge)", () => {
    expect(LIST_HEAD_STICKY).toMatch(/^sticky top-0 /);
    expect(GROUP_HEAD_STICKY).toMatch(/^sticky /);
  });
});
