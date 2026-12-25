/**
 * The automated-pr-guard workflow's I/O: gathers the facts classify() needs through the GitHub
 * API, then labels the pull request, comments and closes it (a dry run only labels). It never
 * reads the pull request's code — only its metadata, its issues and the author's public activity.
 *
 * `github`, `context` and `core` are the objects actions/github-script provides.
 */
import {
  CLOSE_COMMENT,
  FLAG_LABEL,
  classify,
  closingRefs,
  fanoutQuery,
  grantsWrite,
  parseAllowlist,
  reopenersAfterGuardClose,
  skipReason,
} from "./automated-pr-guard.mjs";

const CLOSING_ISSUES_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 25) { nodes { number repository { nameWithOwner } } }
    }
  }
}`;

async function closingIssueNumbers(github, owner, repo, pr) {
  const fullName = `${owner}/${repo}`;
  const numbers = new Set(closingRefs(pr.body, fullName));
  const data = await github.graphql(CLOSING_ISSUES_QUERY, { owner, repo, number: pr.number });
  for (const node of data.repository.pullRequest.closingIssuesReferences.nodes) {
    if (node.repository.nameWithOwner.toLowerCase() === fullName.toLowerCase())
      numbers.add(node.number);
  }
  return [...numbers];
}

async function fetchIssues(github, owner, repo, numbers) {
  const issues = [];
  for (const issue_number of numbers) {
    try {
      const { data } = await github.rest.issues.get({ owner, repo, issue_number });
      issues.push(data);
    } catch (error) {
      if (error.status !== 404 && error.status !== 410) throw error;
    }
  }
  return issues;
}

async function fetchComments(github, owner, repo, issues) {
  const comments = [];
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const page = await github.paginate(github.rest.issues.listComments, {
      owner,
      repo,
      issue_number: issue.number,
      per_page: 100,
    });
    comments.push(...page);
  }
  return comments;
}

async function maintainerReopeners(github, owner, repo, pr) {
  const timeline = await github.paginate(github.rest.issues.listEventsForTimeline, {
    owner,
    repo,
    issue_number: pr.number,
    per_page: 100,
  });
  const writers = [];
  for (const username of new Set(reopenersAfterGuardClose(timeline))) {
    try {
      const { data } = await github.rest.repos.getCollaboratorPermissionLevel({
        owner,
        repo,
        username,
      });
      if (grantsWrite(data)) writers.push(username);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  return { timeline, writers };
}

async function ensureLabel(github, owner, repo) {
  try {
    await github.rest.issues.getLabel({ owner, repo, name: FLAG_LABEL });
  } catch (error) {
    if (error.status !== 404) throw error;
    try {
      await github.rest.issues.createLabel({
        owner,
        repo,
        name: FLAG_LABEL,
        color: "ededed",
        description: "Flagged by the automated-pr-guard workflow as an unsupervised automated PR",
      });
    } catch (createError) {
      // 422: a concurrent run created it first.
      if (createError.status !== 422) throw createError;
    }
  }
}

/**
 * @param env { DRY_RUN, FANOUT_MIN_PRS, FANOUT_MIN_REPOS, FANOUT_DAYS } — only DRY_RUN "true"
 *   holds back the comment and the close.
 * @param allowlistText contents of .github/automated-pr-allowlist.txt
 * @returns { action: "skip" | "pass" | "label" | "close", reasons }
 */
export async function run({ github, context, core, env = {}, allowlistText = "" }) {
  const { owner, repo } = context.repo;
  const pr = context.payload.pull_request;
  const dryRun = String(env.DRY_RUN ?? "").toLowerCase() === "true";
  const days = Number(env.FANOUT_DAYS ?? 7);
  const options = {
    allowlist: parseAllowlist(allowlistText),
    minPrs: Number(env.FANOUT_MIN_PRS ?? 5),
    minRepos: Number(env.FANOUT_MIN_REPOS ?? 3),
  };

  const report = async (action, reasons) => {
    core.info(`#${pr.number}: ${action} — ${reasons.join("; ")}`);
    await core.summary
      .addHeading(`Automated PR guard: #${pr.number} — ${action}${dryRun ? " (dry run)" : ""}`, 3)
      .addList(reasons)
      .write();
    return { action, reasons };
  };

  const early = skipReason(pr);
  if (early) return report("skip", [early]);

  const numbers = await closingIssueNumbers(github, owner, repo, pr);
  const issues = await fetchIssues(github, owner, repo, numbers);
  const comments = await fetchComments(github, owner, repo, issues);
  let verdict = classify(pr, issues, comments, null, options);
  if (verdict.pending) {
    const { data } = await github.request("GET /search/issues", {
      q: fanoutQuery(pr, days),
      per_page: 100,
    });
    verdict = classify(pr, issues, comments, data, options);
  }
  if (!verdict.flag) return report("pass", verdict.reasons);

  const { timeline, writers } = await maintainerReopeners(github, owner, repo, pr);
  const skip = skipReason(pr, timeline, writers);
  if (skip) return report("skip", [skip, ...verdict.reasons]);

  await ensureLabel(github, owner, repo);
  await github.rest.issues.addLabels({
    owner,
    repo,
    issue_number: pr.number,
    labels: [FLAG_LABEL],
  });
  if (dryRun) return report("label", verdict.reasons);

  await github.rest.issues.createComment({
    owner,
    repo,
    issue_number: pr.number,
    body: CLOSE_COMMENT,
  });
  await github.rest.pulls.update({ owner, repo, pull_number: pr.number, state: "closed" });
  return report("close", verdict.reasons);
}
