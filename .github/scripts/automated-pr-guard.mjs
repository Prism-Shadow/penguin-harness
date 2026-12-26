/**
 * Decides whether a pull request looks like an unsupervised automated submission.
 *
 * Pure: every fact arrives as an argument (REST/GraphQL objects the caller fetched), so the
 * workflow (automated-pr-guard-run.mjs) and an offline replay over past pull requests feed it
 * the same way. A pull request is flagged only when all four signals hold:
 *
 *   1. its author is an outsider (author_association NONE or FIRST_TIME_CONTRIBUTOR) who is not
 *      on the allowlist;
 *   2. it closes at least one issue, and every issue it closes was opened by someone else;
 *   3. the author never commented on any of those issues before opening the pull request;
 *   4. fan-out: in the days before it, the author opened many pull requests across several
 *      other repositories (repositories the author owns do not count).
 */

export const FLAG_LABEL = "AI generated";
export const SKIP_LABEL = "human-verified";
export const GUARD_LOGIN = "github-actions[bot]";
export const CLOSE_COMMENT =
  "Thank you for fixing it. We do not accept automated PR submissions without human supervision.\n" +
  "If you have any questions, please email me.";

export const DEFAULT_THRESHOLDS = { minPrs: 5, minRepos: 3, days: 7 };

const OUTSIDER_ASSOCIATIONS = new Set(["NONE", "FIRST_TIME_CONTRIBUTOR"]);
const WRITE_PERMISSIONS = new Set(["admin", "maintain", "write"]);

const sameLogin = (a, b) =>
  typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/** One login per line; `#` starts a comment. Returns lower-cased logins. */
export function parseAllowlist(text) {
  const logins = new Set();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const login = line.replace(/#.*/, "").trim();
    if (login) logins.add(login.toLowerCase());
  }
  return logins;
}

/**
 * Issue numbers of `repo` ("owner/name") that the body closes with a GitHub closing keyword:
 * `Fixes #12`, `closes: owner/name#12`, `Resolved https://github.com/owner/name/issues/12`.
 */
export function closingRefs(body, repo) {
  const escaped = repo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+` +
      String.raw`(?:#(\d+)|${escaped}#(\d+)|https://github\.com/${escaped}/issues/(\d+))\b`,
    "gi",
  );
  const numbers = new Set();
  for (const match of String(body ?? "").matchAll(pattern)) {
    numbers.add(Number(match[1] ?? match[2] ?? match[3]));
  }
  return [...numbers];
}

/** The search query for the author's pull requests in the window before this one. */
export function fanoutQuery(pr, days = DEFAULT_THRESHOLDS.days) {
  const end = new Date(pr.created_at);
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
  const login = pr.user.login;
  return `type:pr author:${login} created:${iso(start)}..${iso(end)} -repo:${pr.base.repo.full_name} -user:${login}`;
}

/** "owner/name" from a search item (repository_url) or a plain { repo } fixture. */
function itemRepo(item) {
  if (typeof item.repo === "string") return item.repo;
  const match = /\/repos\/([^/]+\/[^/]+)$/.exec(item.repository_url ?? "");
  return match ? match[1] : "";
}

/**
 * @param pr        REST pull request (user.login, author_association, created_at, base.repo.full_name)
 * @param issues    REST issues the pull request closes (pull requests among them are ignored)
 * @param comments  REST comments on those issues
 * @param fanout    REST search result for fanoutQuery(pr), or null when not fetched yet
 * @param options   { allowlist: Iterable<string>, minPrs, minRepos }
 * @returns { flag, reasons, pending } — `pending` is true when only the fan-out is unknown.
 */
export function classify(pr, issues, comments, fanout, options = {}) {
  const minPrs = options.minPrs ?? DEFAULT_THRESHOLDS.minPrs;
  const minRepos = options.minRepos ?? DEFAULT_THRESHOLDS.minRepos;
  const allowlist = new Set([...(options.allowlist ?? [])].map((l) => l.toLowerCase()));
  const author = pr.user.login;
  const repo = pr.base.repo.full_name;
  const reasons = [];
  const miss = (reason) => ({ flag: false, reasons: [...reasons, reason], pending: false });

  if (!OUTSIDER_ASSOCIATIONS.has(pr.author_association)) {
    return miss(`author association is ${pr.author_association}`);
  }
  if (allowlist.has(author.toLowerCase())) return miss(`@${author} is on the allowlist`);
  reasons.push(`outside author (${pr.author_association})`);

  const closed = issues.filter((issue) => !issue.pull_request);
  if (closed.length === 0) return miss("closes no issue");
  const own = closed.filter((issue) => sameLogin(issue.user?.login, author));
  if (own.length > 0) return miss(`closes an issue the author opened (#${own[0].number})`);
  const list = closed.map((issue) => `#${issue.number} by @${issue.user?.login}`).join(", ");
  reasons.push(`closes ${list}`);

  const openedAt = Date.parse(pr.created_at);
  const earlier = comments.find(
    (comment) =>
      sameLogin(comment.user?.login, author) && Date.parse(comment.created_at) < openedAt,
  );
  if (earlier) return miss("author commented on the issue before opening the PR");
  reasons.push("no earlier comment by the author on the issue");

  if (fanout == null) return { flag: false, reasons, pending: true };
  const elsewhere = (fanout.items ?? [])
    .map(itemRepo)
    .filter((name) => name && name.toLowerCase() !== repo.toLowerCase())
    .filter((name) => !sameLogin(name.split("/")[0], author));
  const repos = new Set(elsewhere.map((name) => name.toLowerCase()));
  const fact = `${elsewhere.length} PRs across ${repos.size} other repositories in the window`;
  if (elsewhere.length < minPrs || repos.size < minRepos)
    return miss(`fan-out below threshold: ${fact}`);
  reasons.push(`fan-out: ${fact}`);
  return { flag: true, reasons, pending: false };
}

/** Logins that reopened the pull request after the guard had closed it. */
export function reopenersAfterGuardClose(timeline, guardLogin = GUARD_LOGIN) {
  const reopeners = [];
  let guardClosed = false;
  for (const event of timeline) {
    if (event.event === "closed" && sameLogin(event.actor?.login, guardLogin)) guardClosed = true;
    if (event.event === "reopened" && guardClosed && event.actor?.login)
      reopeners.push(event.actor.login);
  }
  return reopeners;
}

/** True for a collaborator-permission response that grants write access or more. */
export function grantsWrite(permission) {
  return (
    WRITE_PERMISSIONS.has(permission?.permission) || WRITE_PERMISSIONS.has(permission?.role_name)
  );
}

/**
 * Why the guard leaves this pull request alone, or null.
 * @param writers logins among reopenersAfterGuardClose(timeline) that have write access
 */
export function skipReason(pr, timeline = [], writers = []) {
  if (pr.state && pr.state !== "open") return `the pull request is ${pr.state}`;
  if ((pr.labels ?? []).some((label) => (label.name ?? label) === SKIP_LABEL)) {
    return `labelled ${SKIP_LABEL}`;
  }
  const maintainer = reopenersAfterGuardClose(timeline).find((login) =>
    writers.some((w) => sameLogin(w, login)),
  );
  if (maintainer) return `@${maintainer} reopened it after the guard closed it`;
  return null;
}
