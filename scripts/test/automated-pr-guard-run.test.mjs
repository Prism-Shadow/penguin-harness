/**
 * Given the automated-PR guard workflow running against a fake GitHub API, when a pull request
 * event arrives:
 * - in a dry run, a flagged pull request (#2067's real data) gets the "AI generated" label —
 *   created when the repository lacks it — and nothing else: no comment, no close;
 * - outside a dry run, it gets the label, exactly the agreed comment, and is closed;
 * - a pull request whose author discussed the issue first is left untouched;
 * - a pull request a maintainer reopened after the guard closed it is left untouched;
 * - a pull request labelled human-verified is left untouched without any API call.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { run } from "../../.github/scripts/automated-pr-guard-run.mjs";

const REPO = { owner: "Prism-Shadow", repo: "penguin-harness" };
const real = JSON.parse(
  readFileSync(new URL("./fixtures/automated-pr-guard/pr-2067.json", import.meta.url), "utf8"),
);
const AGREED_COMMENT =
  "Thank you for fixing it. We do not accept automated PR submissions without human supervision.\n" +
  "If you have any questions, please email me.";

const notFound = () => Object.assign(new Error("Not Found"), { status: 404 });

/** One fake per boundary: the slice of Octokit that actions/github-script hands the workflow. */
function fakeGitHub({
  issues = [],
  comments = {},
  fanout,
  timeline = [],
  permissions = {},
  labelExists = false,
}) {
  const calls = [];
  const writes = [];
  const rest = {
    issues: {
      get: async ({ issue_number }) => {
        calls.push("issues.get");
        const found = issues.find((i) => i.number === issue_number);
        if (!found) throw notFound();
        return { data: found };
      },
      listComments: async ({ issue_number }) => ({ data: comments[issue_number] ?? [] }),
      listEventsForTimeline: async () => ({ data: timeline }),
      getLabel: async () => {
        if (!labelExists) throw notFound();
        return { data: {} };
      },
      createLabel: async ({ name }) => {
        writes.push(["createLabel", name]);
        labelExists = true;
        return { data: {} };
      },
      addLabels: async ({ issue_number, labels }) =>
        writes.push(["addLabels", issue_number, labels]),
      createComment: async ({ issue_number, body }) =>
        writes.push(["createComment", issue_number, body]),
    },
    repos: {
      getCollaboratorPermissionLevel: async ({ username }) => {
        if (!(username in permissions)) throw notFound();
        return { data: { permission: permissions[username] } };
      },
    },
    pulls: {
      update: async ({ pull_number, state }) => writes.push(["update", pull_number, state]),
    },
  };
  return {
    calls,
    writes,
    rest,
    graphql: async () => {
      calls.push("graphql");
      const nodes = issues.map(({ number }) => ({
        number,
        repository: { nameWithOwner: `${REPO.owner}/${REPO.repo}` },
      }));
      return { repository: { pullRequest: { closingIssuesReferences: { nodes } } } };
    },
    paginate: async (method, params) => (await method(params)).data,
    request: async (route) => {
      assert.equal(route, "GET /search/issues");
      return { data: fanout };
    },
  };
}

function fakeCore() {
  const summary = {
    lines: [],
    addHeading(text) {
      this.lines.push(text);
      return this;
    },
    addList(items) {
      this.lines.push(...items);
      return this;
    },
    async write() {},
  };
  return { info() {}, summary };
}

const guard = (github, pr, env) =>
  run({ github, context: { repo: REPO, payload: { pull_request: pr } }, core: fakeCore(), env });

const realGitHub = (extra = {}) =>
  fakeGitHub({ issues: real.issues, comments: {}, fanout: real.fanout, ...extra });

describe("automated-pr-guard workflow", () => {
  it("labels #2067 in a dry run, creating the label, and neither comments nor closes", async () => {
    const github = realGitHub();
    const result = await guard(github, real.pr, { DRY_RUN: "true" });
    assert.equal(result.action, "label");
    assert.deepEqual(github.writes, [
      ["createLabel", "AI generated"],
      ["addLabels", 2067, ["AI generated"]],
    ]);
  });

  it("outside a dry run, labels #2067, posts exactly the agreed comment and closes it", async () => {
    const github = realGitHub({ labelExists: true });
    const result = await guard(github, real.pr, { DRY_RUN: "false" });
    assert.equal(result.action, "close");
    assert.deepEqual(github.writes, [
      ["addLabels", 2067, ["AI generated"]],
      ["createComment", 2067, AGREED_COMMENT],
      ["update", 2067, "closed"],
    ]);
  });

  it("leaves a pull request alone when its author discussed the issue first", async () => {
    const earlier = { user: { login: real.pr.user.login }, created_at: "2026-12-01T00:00:00Z" };
    const github = realGitHub({ comments: { 1955: [earlier] } });
    const result = await guard(github, real.pr, { DRY_RUN: "false" });
    assert.equal(result.action, "pass");
    assert.deepEqual(github.writes, []);
  });

  it("leaves a pull request alone once a maintainer reopened it after the guard closed it", async () => {
    const timeline = [
      { event: "closed", actor: { login: "github-actions[bot]" } },
      { event: "reopened", actor: { login: "hiyouga" } },
    ];
    const github = realGitHub({ timeline, permissions: { hiyouga: "admin" } });
    const result = await guard(github, real.pr, { DRY_RUN: "false" });
    assert.equal(result.action, "skip");
    assert.deepEqual(github.writes, []);
  });

  it("leaves a human-verified pull request alone without calling the API", async () => {
    const github = realGitHub();
    const pr = { ...real.pr, labels: [{ name: "human-verified" }] };
    const result = await guard(github, pr, { DRY_RUN: "false" });
    assert.equal(result.action, "skip");
    assert.deepEqual([github.calls, github.writes], [[], []]);
  });
});
