/**
 * The RFC surface's checks (scripts/check-rfcs.mjs).
 *
 * - Given a header carrying hand-kept PR or Rev lines, then each is refused.
 * - Given a document whose body changed against the base, then its `## Changes` must rise;
 *   given a change to the header alone, then no new version is needed.
 * - Given the English and Chinese pair, then both exist and record the same versions.
 * - Given `## Invariants`, then it is optional, and each entry needs its `>` statement.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRfcs, compareSemver, splitDoc, versionsOf } from "../check-rfcs.mjs";

const doc = ({ header = "", body = "", changes = ["v1.0.0"], invariants = "" } = {}) =>
  [
    "# PRFC-0042 Example",
    "",
    "- Feature Name: `example`",
    "- Start Date: 2026-11-29",
    header,
    "",
    "## Summary",
    "",
    body || "One paragraph.",
    "",
    "## Motivation",
    "",
    "Why.",
    "",
    "## Reference-level explanation",
    "",
    "How.",
    "",
    invariants,
    "## Changes",
    "",
    ...changes.flatMap((v) => [`### ${v}`, "", "- Item", ""]),
  ].join("\n");

const pair = (en, zh = en) =>
  new Map([
    ["PRFC-0042-example.md", en],
    ["PRFC-0042-example.zh.md", zh],
  ]);

test("a well-formed pair passes", () => {
  assert.deepEqual(checkRfcs(pair(doc())), []);
});

test("hand-kept PR and Rev header lines are refused", () => {
  const errors = checkRfcs(
    pair(
      doc({
        header: [
          "- PRFC PR: none yet (native to this repository)",
          "- Implementation PR: [#1](https://github.com/x/y/pull/1)",
          "> **Rev**: v1.0.0",
        ].join("\n"),
      }),
      doc(),
    ),
  );
  assert.equal(errors.length, 3);
  assert.match(errors[0], /kept by hand/);
});

test("a body change needs a higher version; a header-only change does not", () => {
  const base = pair(doc());
  assert.deepEqual(checkRfcs(pair(doc({ header: "- Related: PRFC-0001" })), base), []);
  const changed = checkRfcs(pair(doc({ body: "A new paragraph." })), base);
  assert.equal(changed.length, 2);
  assert.match(changed[0], /needs a version above v1\.0\.0/);
  assert.deepEqual(
    checkRfcs(pair(doc({ body: "A new paragraph.", changes: ["v1.1.0", "v1.0.0"] })), base),
    [],
  );
});

test("the Chinese pair must exist and record the same versions", () => {
  const missing = checkRfcs(new Map([["PRFC-0042-example.md", doc()]]));
  assert.match(missing[0], /Chinese pair/);
  const differ = checkRfcs(pair(doc({ changes: ["v1.1.0", "v1.0.0"] }), doc()));
  assert.match(differ[0], /differ/);
});

test("versions are SemVer, and Invariants entries carry a statement", () => {
  assert.match(checkRfcs(pair(doc({ changes: ["v1.0"] })))[0], /not a SemVer/);
  const invariants =
    "## Invariants\n\n### Kept\n\n> However X changes, Y still holds.\n\nWhy.\n\n### Bare\n\nNo statement.\n\n";
  const errors = checkRfcs(pair(doc({ invariants })));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /"Bare" has no one-sentence/);
});

test("helpers: header split, versions, SemVer order", () => {
  assert.match(splitDoc(doc()).header, /Start Date/);
  assert.deepEqual(versionsOf(doc({ changes: ["v2.0.0", "v1.0.0"] }), "Changes"), [
    "v2.0.0",
    "v1.0.0",
  ]);
  assert.ok(compareSemver("v1.0.0-rc.2", "v1.0.0-rc.10") < 0);
  assert.ok(compareSemver("v1.10.0", "v1.9.0") > 0);
});
