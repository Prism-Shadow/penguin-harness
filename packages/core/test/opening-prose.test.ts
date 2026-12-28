/** What of an opening a compaction that writes no new summary carries on. */
import { describe, expect, it } from "vitest";
import { buildContextSummaryText } from "@prismshadow/amsp/markers";
import { assistantText, requestBegin, requestEnd, userText } from "@prismshadow/amsp/records";
import type { TextPayload } from "@prismshadow/amsp/records";
import { buildCompactionHandoff } from "../src/engine/compaction-carry.js";
import { assembleOpeningMessage, openingProse } from "../src/engine/compaction/opening-assembly.js";

const SUMMARY = [
  "## Request",
  "migrate users",
  "",
  "## Session scratchpad",
  "notes at x",
  "",
  "## Running background tasks (snapshot at noon)",
  "none",
  "",
  "## Next steps",
  "NEVER touch billing",
].join("\n");

const opening = (summaryBody: string) =>
  assembleOpeningMessage({
    outcome: "summary",
    summaryBody,
    evictedPrefix: [],
    retainedTail: [],
    restoredState: {
      userMessages: [],
      fileCandidates: [],
      maxFiles: 0,
      maxTotalFileTokens: 0,
      backgroundTasksSection: "## Running background tasks (snapshot at one)\n- the build",
    },
    tracePath: "/t/s_001.jsonl",
    workspaceDir: "/ws",
  });

describe("openingProse", () => {
  it("keeps all of a summary written before sections were restored, whatever its headings", () => {
    const old = userText(buildContextSummaryText(SUMMARY, "/t/s_001.jsonl"), "harness");
    expect(openingProse(old)).toBe(SUMMARY);
  });

  it("leaves out the state restored behind the summary, and nothing of the summary", () => {
    const record = opening(SUMMARY);
    expect((record!.payload as TextPayload).text).toContain("- the build");
    const prose = openingProse(record)!;
    expect(prose).toContain("NEVER touch billing");
    expect(prose).toContain("notes at x");
    expect(prose).not.toContain("- the build");
  });

  it("doesn't cut a hand-off note that quotes an opening with restored state", () => {
    const note = buildCompactionHandoff(
      [
        opening("SHORT SUMMARY")!,
        userText("ASKED"),
        requestBegin(),
        assistantText("ANSWERED"),
        requestEnd("completed"),
      ],
      { tracePath: "/t/s_002.jsonl" },
    );
    expect(note).toContain("SHORT SUMMARY");
    expect(note).not.toContain("- the build");
    const prose = openingProse(userText(note, "harness"))!;
    expect(prose).toContain("ANSWERED");
    expect(prose).toContain("/t/s_002.jsonl");
  });

  it("isn't cut by a summary that quotes the line the restored state stands behind", () => {
    const text = (opening(SUMMARY)!.payload as TextPayload).text;
    const lead = text.split("\n").find((line) => line.startsWith("The sections below"))!;
    const prose = openingProse(opening(`before\n${lead}\nNEVER touch billing`))!;
    expect(prose).toContain("NEVER touch billing");
    expect(prose).not.toContain("- the build");
  });
});
