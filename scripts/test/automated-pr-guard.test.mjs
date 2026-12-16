/**
 * Given a pull request, the issues it closes, the comments on them and the author's recent
 * pull requests elsewhere, when the automated-PR guard classifies it:
 * - the pull request that prompted the guard (#2067, real data) is flagged;
 * - a contributor with history here, an allowlisted login, or an author who closes an issue of
 *   their own is never flagged;
 * - an author who discussed the issue before opening the pull request is not flagged, while a
 *   comment after opening does not clear them;
 * - a pull request that closes nothing is not flagged, and a closing keyword in the body counts
 *   as much as a linked issue;
 * - fan-out below either threshold is not flagged, and the author's own repositories and this
 *   repository do not count towards it;
 * - while the fan-out is unknown and everything else holds, the verdict is pending, not a flag;
 * - the human-verified label, a closed pull request, and a maintainer's reopen after the guard
 *   closed it all exempt the pull request; a reopen by the author does not.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  classify,
  closingRefs,
  fanoutQuery,
  parseAllowlist,
  skipReason,
} from "../../.github/scripts/automated-pr-guard.mjs";

const REPO = "Prism-Shadow/penguin-harness";
const real = JSON.parse(
  readFileSync(new URL("./fixtures/automated-pr-guard/pr-2067.json", import.meta.url), "utf8"),
);

function pr(overrides = {}) {
  return {
    number: 9001,
    state: "open",
    user: { login: "drive-by" },
    author_association: "NONE",
    created_at: "2026-12-07T10:00:00Z",
    body: "Fixes #42.",
    labels: [],
    base: { repo: { full_name: REPO } },
    ...overrides,
  };
}
const issue = (number, login = "maintainer") => ({ number, user: { login } });
const comment = (login, created_at) => ({ user: { login }, created_at });
const fanout = (...repos) => ({
  total_count: repos.length,
  items: repos.map((name) => ({ repository_url: `https://api.github.com/repos/${name}` })),
});
const busy = fanout("a/one", "a/one", "b/two", "c/three", "c/three", "d/four");

describe("classify", () => {
  it("flags #2067, an agent's fix for an issue its author never discussed", () => {
    const verdict = classify(real.pr, real.issues, real.comments, real.fanout);
    assert.equal(verdict.flag, true, verdict.reasons.join("; "));
    assert.match(verdict.reasons.at(-1), /fan-out: \d+ PRs across \d+ other repositories/);
  });

  it("never flags a contributor who already has history in the repository", () => {
    for (const author_association of ["CONTRIBUTOR", "COLLABORATOR", "MEMBER", "OWNER"]) {
      const verdict = classify(pr({ author_association }), [issue(42)], [], busy);
      assert.equal(verdict.flag, false, author_association);
    }
  });

  it("never flags an allowlisted login, whatever its case", () => {
    const allowlist = parseAllowlist("# vouched for\nDrive-By  # met at the meetup\n");
    assert.equal(classify(pr(), [issue(42)], [], busy, { allowlist }).flag, false);
  });

  it("does not flag an author who closes an issue they opened themselves", () => {
    const verdict = classify(pr(), [issue(42), issue(43, "Drive-By")], [], busy);
    assert.equal(verdict.flag, false);
  });

  it("does not flag an author who commented on the issue before opening the pull request", () => {
    const comments = [comment("drive-by", "2026-12-01T00:00:00Z")];
    assert.equal(classify(pr(), [issue(42)], comments, busy).flag, false);
  });

  it("still flags when the author's only comment came after the pull request", () => {
    const comments = [
      comment("maintainer", "2026-12-01T00:00:00Z"),
      comment("drive-by", "2026-12-08T00:00:00Z"),
    ];
    assert.equal(classify(pr(), [issue(42)], comments, busy).flag, true);
  });

  it("does not flag a pull request that closes no issue", () => {
    assert.equal(classify(pr({ body: "Refs #42" }), [], [], busy).flag, false);
    // A number that turned out to be a pull request is not an issue.
    assert.equal(classify(pr(), [{ ...issue(42), pull_request: {} }], [], busy).flag, false);
  });

  it("does not flag fan-out below the PR-count or the repository-count threshold", () => {
    assert.equal(
      classify(pr(), [issue(42)], [], fanout("a/one", "b/two", "c/three", "d/four")).flag,
      false,
    );
    assert.equal(
      classify(pr(), [issue(42)], [], fanout("a/one", "a/one", "a/one", "b/two", "b/two", "b/two"))
        .flag,
      false,
    );
    assert.equal(classify(pr(), [issue(42)], [], busy, { minRepos: 5 }).flag, false);
  });

  it("does not count the author's own repositories or this repository as fan-out", () => {
    const local = fanout(REPO, REPO, "drive-by/scratch", "drive-by/notes", "a/one", "b/two");
    assert.equal(classify(pr(), [issue(42)], [], local).flag, false);
  });

  it("returns a pending verdict, not a flag, while the fan-out is unknown", () => {
    const verdict = classify(pr(), [issue(42)], [], null);
    assert.equal(verdict.flag, false);
    assert.equal(verdict.pending, true);
    assert.equal(
      classify(pr({ author_association: "MEMBER" }), [issue(42)], [], null).pending,
      false,
    );
  });
});

describe("closingRefs", () => {
  it("reads every closing keyword form that names an issue of this repository", () => {
    const body = [
      "Fixes #1. closes: #2",
      `Resolved ${REPO}#3 and fixed https://github.com/${REPO}/issues/4`,
      "Close other/repo#5, refs #6, prefix #7, fixes #1 again",
    ].join("\n");
    assert.deepEqual(
      closingRefs(body, REPO).sort((a, b) => a - b),
      [1, 2, 3, 4],
    );
    assert.deepEqual(closingRefs(null, REPO), []);
  });
});

describe("fanoutQuery", () => {
  it("searches the author's pull requests in the window before this one, outside this repository and their own", () => {
    assert.equal(
      fanoutQuery(pr(), 7),
      `type:pr author:drive-by created:2026-11-30T10:00:00Z..2026-12-07T10:00:00Z -repo:${REPO} -user:drive-by`,
    );
  });
});

describe("skipReason", () => {
  const closedByGuard = { event: "closed", actor: { login: "github-actions[bot]" } };
  const reopenedBy = (login) => ({ event: "reopened", actor: { login } });

  it("exempts a pull request labelled human-verified, or one already closed", () => {
    assert.match(skipReason(pr({ labels: [{ name: "human-verified" }] })), /human-verified/);
    assert.match(skipReason(pr({ state: "closed" })), /closed/);
    assert.equal(skipReason(pr()), null);
  });

  it("exempts a pull request a maintainer reopened after the guard closed it", () => {
    const timeline = [closedByGuard, reopenedBy("maintainer")];
    assert.match(skipReason(pr(), timeline, ["maintainer"]), /@maintainer reopened/);
  });

  it("does not exempt a reopen by someone without write access, or one before any guard close", () => {
    assert.equal(skipReason(pr(), [closedByGuard, reopenedBy("drive-by")], []), null);
    const manual = [{ event: "closed", actor: { login: "maintainer" } }, reopenedBy("maintainer")];
    assert.equal(skipReason(pr(), manual, ["maintainer"]), null);
  });
});
