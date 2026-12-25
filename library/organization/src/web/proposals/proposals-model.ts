/**
 * The proposals page's pure shaping (unit tested, no React): the queue's order, a status's
 * tone, the `proposal:<n>[#<pattern>]` reference grammar every Markdown surface recognizes,
 * how a pattern is matched against a proposal's headings and paragraphs, the one-line text of
 * an event, and what the page may do to a proposal in each status.
 */
import type { ToneName } from "@prismshadow/penguin-ui";
import type {
  ProposalDetail,
  ProposalEvent,
  ProposalItem,
  ProposalSection,
  ProposalStatus,
} from "@prismshadow/penguin-server/api";
import { S } from "@prismshadow/penguin-web/internal";

/**
 * The queue's order: whatever has unread events first (the reader's work), then newest first
 * within each half — the number is the creation order, so it is the date without parsing one.
 */
export function sortProposals<T extends { number: number; unread: number }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    const aUnread = a.unread > 0 ? 1 : 0;
    const bUnread = b.unread > 0 ? 1 : 0;
    if (aUnread !== bUnread) return bUnread - aUnread;
    return b.number - a.number;
  });
}

/**
 * A status as a pill tone, by what it asks of the reader: `ready` waits on the person
 * (attention), `approved` is settled well, `merged` is done and recedes into the neutral
 * emphasis, `rejected` is the one closed badly, `drafting` is nobody's turn but the author's.
 */
export const PROPOSAL_STATUS_TONE: Record<ProposalStatus, ToneName> = {
  drafting: "neutral",
  ready: "attention",
  approved: "success",
  merged: "done",
  rejected: "danger",
};

/** A closed proposal takes no more comments, approvals or rejections. */
export function isProposalClosed(status: ProposalStatus): boolean {
  return status === "merged" || status === "rejected";
}

/**
 * What the caller may do from the action bar. `allowed` is the set of Action keys the server's
 * guards allow the caller on this proposal now (`GET …/actions?subject=proposal:<n>`); the bar
 * follows it rather than repeating the rules. Until it is read (null), the status alone decides.
 * Requesting changes also needs pending comments to send — a parameter, not a guard.
 */
export function proposalActions(
  status: ProposalStatus,
  pendingComments: number,
  allowed: ReadonlySet<string> | null = null,
): {
  requestChanges: boolean;
  approve: boolean;
  reject: boolean;
  markMerged: boolean;
  discuss: boolean;
} {
  const closed = isProposalClosed(status);
  const may = (key: string, byStatus: boolean) => (allowed === null ? byStatus : allowed.has(key));
  return {
    // A discussion with the owner, while there is still something to decide.
    discuss: may("proposal.discuss", !closed),
    requestChanges: may("proposal.requestChanges", !closed) && pendingComments > 0,
    approve: may("proposal.approve", status === "ready"),
    reject: may("proposal.reject", !closed),
    markMerged: may("proposal.merged", status === "approved"),
  };
}

/** A parsed `proposal:<n>[#<pattern>]` reference. */
export interface ProposalRef {
  number: number;
  /** The fragment after `#`: a regular expression over headings and paragraph first lines, whose first capture group labels the link. */
  pattern?: string;
}

/**
 * The reference grammar, as it appears bare in prose: `proposal:` then the number, optionally
 * `#` and a pattern running to the next whitespace. A trailing sentence punctuation mark is not
 * part of the pattern — `see proposal:12.` names #12 — but inside a pattern a dot is a
 * regular-expression dot, so only the last character is given back.
 */
export const PROPOSAL_REF_RE = /proposal:(\d+)(?:#(\S+))?/g;

/** One reference from the whole of `text`, or null when it is not exactly one. */
export function parseProposalRef(text: string): ProposalRef | null {
  const m = /^proposal:(\d+)(?:#(.+))?$/.exec(text.trim());
  if (m === null) return null;
  const number = Number(m[1]);
  if (!Number.isSafeInteger(number) || number <= 0) return null;
  const pattern = m[2] === undefined ? undefined : trimPatternPunctuation(m[2]);
  return pattern === undefined || pattern === "" ? { number } : { number, pattern };
}

/**
 * Sentence punctuation a bare reference at the end of a sentence would otherwise swallow.
 * A closing bracket is only punctuation when nothing inside the pattern opened it: the
 * capture group of `proposal:12#Rename (\w+)` ends in `)` and keeps it.
 */
export function trimPatternPunctuation(pattern: string): string {
  const last = pattern.at(-1);
  if (last === undefined) return pattern;
  if (/[.,;:!?]/.test(last)) return pattern.slice(0, -1);
  const open = last === ")" ? "(" : last === "]" ? "[" : last === "}" ? "{" : null;
  if (open === null) return pattern;
  const opened = pattern.split(open).length - 1;
  const closed = pattern.split(last).length - 1;
  return closed > opened ? pattern.slice(0, -1) : pattern;
}

/** A reference as its canonical text, the value the capsule element carries. */
export function proposalRefText(ref: ProposalRef): string {
  return ref.pattern === undefined
    ? `proposal:${ref.number}`
    : `proposal:${ref.number}#${ref.pattern}`;
}

/** Where a pattern landed: the element to scroll to, and what the first capture group said. */
export interface ProposalMatch {
  /** A section id or a paragraph id. */
  targetId: string;
  /** The first capture group, or the whole match when the pattern has none. */
  label: string;
}

/**
 * The first heading, then the first paragraph first line, the pattern matches, in document
 * order. A pattern that is not a regular expression matches nothing rather than throwing: it
 * came from somebody's prose.
 */
export function matchProposalPattern(
  detail: Pick<ProposalDetail, "sections">,
  pattern: string,
): ProposalMatch | null {
  let re: RegExp;
  try {
    re = new RegExp(pattern);
  } catch {
    return null;
  }
  const found = (id: string, text: string): ProposalMatch | null => {
    const m = re.exec(text);
    if (m === null) return null;
    return { targetId: id, label: m[1] ?? m[0] };
  };
  for (const section of detail.sections) {
    const hit = found(section.id, section.heading);
    if (hit !== null) return hit;
  }
  for (const section of detail.sections) {
    for (const paragraph of section.paragraphs) {
      const firstLine = paragraph.text.split("\n")[0] ?? "";
      const hit = found(paragraph.id, firstLine);
      if (hit !== null) return hit;
    }
  }
  return null;
}

/** The hash the proposals page reads a pattern from (`#p=<encoded pattern>`), or a plain element id. */
export function proposalHashFor(ref: ProposalRef): string {
  return ref.pattern === undefined ? "" : `#p=${encodeURIComponent(ref.pattern)}`;
}

/** What a location hash asks the page to scroll to: a pattern to match, an element id, or nothing. */
export function parseProposalHash(hash: string): { pattern: string } | { targetId: string } | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (raw === "") return null;
  if (raw.startsWith("p=")) {
    try {
      const pattern = decodeURIComponent(raw.slice(2));
      return pattern === "" ? null : { pattern };
    } catch {
      return null;
    }
  }
  return { targetId: raw };
}

/** One line of the timeline: what happened, in the interface language. Read at render time — `S` is a live binding. */
export function eventLine(ev: ProposalEvent, names: ReadonlyMap<string, string>): string {
  const t = S.company.proposals.event;
  switch (ev.kind) {
    case "created":
      return t.created;
    case "revised":
      return t.revised(ev.revision ?? 0);
    case "ready":
      return t.ready;
    case "changes_requested":
      return t.changes_requested(Number(ev.text ?? 0) || 0);
    case "implementation_started":
      return t.implementation_started(ev.text === undefined ? "" : (names.get(ev.text) ?? ev.text));
    case "material_added":
      return t.material_added(ev.text ?? "");
    case "feedback":
      return t.feedback;
    case "runtime_feedback":
      return t.runtime_feedback;
    case "resolved":
      return t.resolved;
    case "approved":
      return t.approved;
    case "merged":
      return t.merged;
    case "rejected":
      return t.rejected;
    case "notify_failed":
      return t.notify_failed;
    case "brief_edited":
      return t.brief_edited;
    case "author": {
      // The text is `<before> → <after>`, two agent ids (the plugin's store).
      const [from = "", to = ""] = (ev.text ?? "").split(" → ");
      return t.author(names.get(from) ?? from, names.get(to) ?? to);
    }
    case "discussion_started":
      return t.discussion_started(ev.text === undefined ? "" : (names.get(ev.text) ?? ev.text));
    case "discussion_concluded":
      return t.discussion_concluded;
    default:
      return ev.kind;
  }
}

/** The events whose `text` is prose the reader wants under the line, not a value the line already spent. */
export function eventDetail(ev: ProposalEvent): string | null {
  if (ev.text === undefined || ev.text === "") return null;
  return ev.kind === "feedback" ||
    ev.kind === "runtime_feedback" ||
    ev.kind === "rejected" ||
    ev.kind === "resolved" ||
    ev.kind === "notify_failed" ||
    ev.kind === "brief_edited" ||
    ev.kind === "discussion_concluded"
    ? ev.text
    : null;
}

/** The separator between a section's paragraphs in its source — the plugin's `PARAGRAPH_GAP`, the one text a comment's offsets index. */
export const PARAGRAPH_GAP = "\n\n";

/** A section's Markdown source: its paragraphs joined by a blank line (the plugin's `sectionSource`). */
export function sectionSource(section: { paragraphs: readonly { text: string }[] }): string {
  return section.paragraphs.map((p) => p.text).join(PARAGRAPH_GAP);
}

/** The span a paragraph occupies in its section's source, or null when the section has no such paragraph. */
export function paragraphSpan(
  section: { paragraphs: readonly { id: string; text: string }[] },
  paragraphId: string,
): { start: number; end: number } | null {
  let at = 0;
  for (const p of section.paragraphs) {
    if (p.id === paragraphId) return { start: at, end: at + p.text.length };
    at += p.text.length + PARAGRAPH_GAP.length;
  }
  return null;
}

/**
 * A section's source as the reader sees it — the Markdown syntax that renders to nothing
 * dropped (fences, inline code marks, emphasis, heading and list marks, a link's target) —
 * with, for every kept character, the source offset it came from. What a selection of the
 * rendered text is matched against, so the match names a range of the source.
 */
export function projectMarkdown(source: string): { plain: string; map: number[] } {
  const plain: string[] = [];
  const map: number[] = [];
  const keep = (i: number) => {
    plain.push(source[i]!);
    map.push(i);
  };
  let i = 0;
  let lineStart = true;
  while (i < source.length) {
    const ch = source[i]!;
    if (lineStart) {
      // A fence line, a heading's marks, a blockquote's bar, a list marker: syntax only.
      const rest = source.slice(i);
      const fence = /^(`{3,}|~{3,})[^\n]*\n?/.exec(rest);
      if (fence !== null) {
        i += fence[0].length;
        continue;
      }
      const lead = /^(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/.exec(rest);
      if (lead !== null) {
        i += lead[0].length;
        lineStart = false;
        continue;
      }
      lineStart = false;
    }
    if (ch === "\n") {
      keep(i);
      i++;
      lineStart = true;
      continue;
    }
    // A link or image: its text stays, its target goes.
    const link = /^!?\[([^\]]*)\]\(([^)]*)\)/.exec(source.slice(i));
    if (link !== null) {
      const textAt = i + (source[i] === "!" ? 2 : 1);
      for (let k = 0; k < link[1]!.length; k++) keep(textAt + k);
      i += link[0].length;
      continue;
    }
    // Emphasis and code marks are syntax; an underscore or asterisk INSIDE a word
    // (`org_desk_notices`, `a*b`) is the word's own and is kept — what the rendering shows.
    if (
      ch === "`" ||
      (isMark(ch) && !isWordChar(source[i - 1])) ||
      (isMark(ch) && !isWordChar(source[i + 1]))
    ) {
      i++;
      continue;
    }
    keep(i);
    i++;
  }
  return { plain: plain.join(""), map };
}

const isMark = (ch: string | undefined): boolean => ch === "*" || ch === "_" || ch === "~";
const isWordChar = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
/** Inline syntax the projection drops; a placed range grows over the ones touching it so the quote is a whole `` `token` `` / `*word*`. */
const isInlineSyntax = (ch: string | undefined): boolean => ch === "`" || isMark(ch);

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

/** `needle` in `haystack` with whitespace collapsed on both sides: the haystack range of the first match, or null. What places a quote in rendered text as well as in source. */
export function findPassage(
  haystack: string,
  needle: string,
): { start: number; end: number } | null {
  const target = collapse(needle);
  if (target === "") return null;
  const chars: string[] = [];
  const map: number[] = [];
  let pendingSpace = false;
  for (let i = 0; i < haystack.length; i++) {
    const ch = haystack[i]!;
    if (/\s/.test(ch)) {
      pendingSpace = chars.length > 0;
      continue;
    }
    if (pendingSpace) {
      chars.push(" ");
      map.push(i);
      pendingSpace = false;
    }
    chars.push(ch);
    map.push(i);
  }
  const hit = chars.join("").indexOf(target);
  if (hit < 0) return null;
  return { start: map[hit]!, end: map[hit + target.length - 1]! + 1 };
}

/**
 * The source range a selection of the rendered text names: the selection found in the
 * source's plain projection (whitespace collapsed), else in the raw source, else — when the
 * words cannot be placed — the whole paragraph the selection began in, else null.
 */
export function rangeOfSelection(
  source: string,
  selectedText: string,
  fallback?: {
    section: { paragraphs: readonly { id: string; text: string }[] };
    paragraphId: string;
  },
): { start: number; end: number } | null {
  const { plain, map } = projectMarkdown(source);
  const inPlain = findPassage(plain, selectedText);
  if (inPlain !== null) {
    let start = map[inPlain.start]!;
    let end = map[inPlain.end - 1]! + 1;
    // Grow over the syntax the projection dropped right at the edges: a selection of the
    // rendered `notifyTicket` names the whole `` `notifyTicket` `` in the source.
    const kept = new Set(map);
    while (start > 0 && isInlineSyntax(source[start - 1]) && !kept.has(start - 1)) start--;
    while (end < source.length && isInlineSyntax(source[end]) && !kept.has(end)) end++;
    return { start, end };
  }
  const raw = findPassage(source, selectedText);
  if (raw !== null) return raw;
  if (fallback !== undefined) return paragraphSpan(fallback.section, fallback.paragraphId);
  return null;
}

/** Whether a comment's passage is in the current revision (else it is listed as one on its own revision). */
export function isStaleComment(comment: { revision: number }, currentRevision: number): boolean {
  return comment.revision !== currentRevision;
}

/** The comments on one section in the current revision, by position; pending ones keep their place. */
export function commentsInSection<
  T extends { sectionId: string; revision: number; range: { start: number } },
>(comments: readonly T[], sectionId: string, currentRevision: number): T[] {
  return comments
    .filter((c) => c.sectionId === sectionId && c.revision === currentRevision)
    .sort((a, b) => a.range.start - b.range.start);
}

/** The comments whose passage the current revision no longer has: listed after the sections with their revision. */
export function orphanComments<T extends { revision: number }>(
  comments: readonly T[],
  currentRevision: number,
): T[] {
  return comments.filter((c) => isStaleComment(c, currentRevision));
}

/** The segment the PR graph takes on the proposals route, where a number would stand (`proposals/graph`). */
export const GRAPH_SEGMENT = "graph";

/** The segment the Activity takes on the proposals route (`proposals/activity`). */
export const ACTIVITY_SEGMENT = "activity";

/** What the `proposals/:number?` page shows: the queue, the PR graph, the Activity, or one proposal. */
export function proposalsRoute(
  param: string | undefined,
): { queue: true } | { graph: true } | { activity: true } | { number: number } {
  if (param === undefined) return { queue: true };
  if (param === GRAPH_SEGMENT) return { graph: true };
  if (param === ACTIVITY_SEGMENT) return { activity: true };
  const n = Number(param);
  return Number.isSafeInteger(n) && n > 0 ? { number: n } : { queue: true };
}

// ---------------------------------------------------------------------------
// The queue's search: GitHub's grammar over the fields a proposal row carries
// ---------------------------------------------------------------------------

/** The query the queue opens on: what is still moving. Merged and rejected proposals are a chip away. */
export const DEFAULT_PROPOSAL_QUERY = "is:open";

/** The keys a token may carry; `status` is spelled the GitHub way too. */
export type ProposalQueryKey = "is" | "author" | "implementer" | "by" | "unread" | "no" | "roadmap";

const QUERY_KEYS: ReadonlySet<string> = new Set([
  "is",
  "status",
  "author",
  "implementer",
  "by",
  "unread",
  "no",
  "roadmap",
]);

export interface ProposalQueryToken {
  key: ProposalQueryKey;
  value: string;
  negated: boolean;
}

export interface ProposalQuery {
  tokens: ProposalQueryToken[];
  /** Free text, lower-cased; every word (or quoted phrase) must match. */
  text: string[];
}

/** The states `is:` accepts; `open` and `closed` are the two halves of the lifecycle. */
const STATE_GROUPS: Record<string, readonly ProposalStatus[]> = {
  open: ["drafting", "ready", "approved"],
  closed: ["merged", "rejected"],
  drafting: ["drafting"],
  ready: ["ready"],
  approved: ["approved"],
  merged: ["merged"],
  rejected: ["rejected"],
};

/** Splits on whitespace, keeping `"a phrase"` (and `key:"a phrase"`) as one word. */
function splitQuery(q: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q)) !== null) {
    const word = m[1] !== undefined ? m[1] : m[2]!;
    // A key glued to an opening quote: `author:"a b` — the regex took the key as a bare word;
    // glue the next phrase back on. Rare, and the plain split is what GitHub does too.
    out.push(word);
  }
  return out;
}

/** `is:open -author:x "two words" text` → tokens and free text. Unknown keys are free text. */
export function parseProposalQuery(q: string): ProposalQuery {
  const tokens: ProposalQueryToken[] = [];
  const text: string[] = [];
  for (const raw of splitQuery(q)) {
    const negated = raw.startsWith("-") && raw.length > 1;
    const word = negated ? raw.slice(1) : raw;
    const at = word.indexOf(":");
    const key = at > 0 ? word.slice(0, at).toLowerCase() : "";
    const value = at > 0 ? word.slice(at + 1).replace(/^"|"$/g, "") : "";
    if (QUERY_KEYS.has(key) && value !== "") {
      tokens.push({
        key: (key === "status" ? "is" : key) as ProposalQueryKey,
        value: value.toLowerCase(),
        negated,
      });
    } else if (raw.trim() !== "") {
      text.push(raw.toLowerCase());
    }
  }
  return { tokens, text };
}

/** One token against one row. */
function tokenMatches(item: ProposalItem, token: ProposalQueryToken): boolean {
  const v = token.value;
  switch (token.key) {
    case "is": {
      const states = STATE_GROUPS[v];
      return states !== undefined && states.includes(item.status);
    }
    case "author":
      return item.author.toLowerCase() === v;
    case "implementer":
      return item.implementer !== null && item.implementer.toLowerCase() === v;
    case "by": {
      const by = item.delegatedBy.toLowerCase();
      return by === v || by === `user:${v}` || by === `agent:${v}`;
    }
    case "unread":
      return v === "yes" || v === "true" ? item.unread > 0 : item.unread === 0;
    case "no":
      return v === "implementer" ? item.implementer === null : false;
    // `roadmap:3` (or `roadmap:#3`): the proposals an item of roadmap #3 leads to.
    case "roadmap":
      return (item.roadmaps ?? []).some((r) => `${r.number}` === v.replace(/^#/, ""));
  }
}

/**
 * Same key = OR (`is:ready is:approved` is either), different keys = AND; a negated token
 * excludes; free text must all appear in `#<number>` or the title, case-insensitively.
 */
export function matchesProposalQuery(item: ProposalItem, query: ProposalQuery): boolean {
  const byKey = new Map<ProposalQueryKey, ProposalQueryToken[]>();
  for (const t of query.tokens) {
    const list = byKey.get(t.key) ?? [];
    list.push(t);
    byKey.set(t.key, list);
  }
  for (const list of byKey.values()) {
    const positive = list.filter((t) => !t.negated);
    if (positive.length > 0 && !positive.some((t) => tokenMatches(item, t))) return false;
    if (list.some((t) => t.negated && tokenMatches(item, t))) return false;
  }
  const hay = `#${item.number} ${item.title.toLowerCase()}`;
  return query.text.every((word) => hay.includes(word));
}

/** The rows a query keeps, in the queue's order. */
export function filterProposals(items: readonly ProposalItem[], q: string): ProposalItem[] {
  const query = parseProposalQuery(q);
  return items.filter((p) => matchesProposalQuery(p, query));
}

const tokenText = (key: ProposalQueryKey, value: string): string => `${key}:${value}`;

/** Whether the query carries `key:value` (un-negated); with no value, whether it carries any `key:`. */
export function hasToken(q: string, key: ProposalQueryKey, value?: string): boolean {
  return parseProposalQuery(q).tokens.some(
    (t) => !t.negated && t.key === key && (value === undefined || t.value === value.toLowerCase()),
  );
}

/** The query with every `key:` token (or just `key:value`) removed; free text and other keys stay in place. */
export function withoutToken(q: string, key: ProposalQueryKey, value?: string): string {
  const keep = splitQuery(q).filter((raw) => {
    const parsed = parseProposalQuery(raw).tokens[0];
    if (parsed === undefined) return true;
    return !(parsed.key === key && (value === undefined || parsed.value === value.toLowerCase()));
  });
  return keep.map((w) => (/\s/.test(w) ? `"${w}"` : w)).join(" ");
}

/** The query with `key:value` added once (a chip going on); with `replace`, every other `key:` token goes first. */
export function withToken(
  q: string,
  key: ProposalQueryKey,
  value: string,
  opts: { replace?: boolean } = {},
): string {
  const base = opts.replace === true ? withoutToken(q, key) : q;
  if (hasToken(base, key, value)) return base;
  const stripped = base.trim();
  return stripped === "" ? tokenText(key, value) : `${stripped} ${tokenText(key, value)}`;
}

// ---------------------------------------------------------------------------
// The file panel beside the proposal
// ---------------------------------------------------------------------------

/** A file the panel shows: its path under the proposal's base, and the row's name pattern, if any. */
export interface ProposalFileRef {
  file: string;
  name?: string;
}

/** The file the panel has open, from the page's query (`?file=<path>[&name=<pattern>]`); null when it is closed. */
export function proposalFileParam(search: string): ProposalFileRef | null {
  const query = new URLSearchParams(search);
  const file = query.get("file");
  if (file === null || file === "") return null;
  const name = query.get("name");
  return name === null || name === "" ? { file } : { file, name };
}

/** The query with the panel's file set (or, for null, removed); every other parameter stays. */
export function withProposalFile(search: string, ref: ProposalFileRef | null): string {
  const query = new URLSearchParams(search);
  query.delete("file");
  query.delete("name");
  if (ref !== null) {
    query.set("file", ref.file);
    if (ref.name !== undefined && ref.name !== "") query.set("name", ref.name);
  }
  const out = query.toString();
  return out === "" ? "" : `?${out}`;
}

/** One line a name pattern matches: its index (0-based) and the span to mark in it. */
export interface LineMatch {
  line: number;
  start: number;
  end: number;
}

/**
 * The lines of `content` a scope or test row's name pattern matches, each with the span to mark:
 * the first capture group when the pattern has one and it took part, else the whole match. The
 * pattern is a regular expression (the server compiles it at publish); one that does not compile
 * here matches nothing, so null tells the caller to say so rather than show an empty result.
 */
export function matchingLines(content: string, pattern: string): LineMatch[] | null {
  let re: RegExp;
  try {
    // `d` for the indices of the capture group; one match per line is enough to mark it.
    re = new RegExp(pattern, "d");
  } catch {
    return null;
  }
  const out: LineMatch[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = re.exec(lines[i]!);
    if (m === null) continue;
    const span = m.indices?.[1] ?? m.indices?.[0];
    out.push({ line: i, start: span?.[0] ?? m.index, end: span?.[1] ?? m.index + m[0].length });
  }
  return out;
}

// ---------------------------------------------------------------------------
// What changed since the approved revision
// ---------------------------------------------------------------------------

/**
 * The edit script of two sequences under the longest common subsequence: `same` pairs an
 * item of each, `del` takes one of `a`, `add` one of `b`. O(n·m) — a proposal's paragraphs
 * and words are few, and callers cap what they hand in.
 */
function lcsScript<T>(
  a: readonly T[],
  b: readonly T[],
): Array<{ kind: "same" | "add" | "del"; i: number; j: number }> {
  const n = a.length;
  const m = b.length;
  // lcs[i][j] = length of the LCS of a[i..] and b[j..]
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: Array<{ kind: "same" | "add" | "del"; i: number; j: number }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) out.push({ kind: "same", i: i++, j: j++ });
    else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) out.push({ kind: "del", i: i++, j });
    else out.push({ kind: "add", i, j: j++ });
  }
  while (i < n) out.push({ kind: "del", i: i++, j });
  while (j < m) out.push({ kind: "add", i, j: j++ });
  return out;
}

/** Past this many table cells a word diff is not attempted: the paragraph shows as removed + added. */
const WORD_DIFF_CELLS = 200_000;

/**
 * A paragraph's words for the inline diff: whitespace runs are tokens of their own (so the
 * text joins back exactly), each CJK character and CJK punctuation mark is a token (those
 * scripts write no spaces), and every other run of characters is one word.
 */
export function tokenizeWords(text: string): string[] {
  return (
    text.match(
      /\s+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]+/gu,
    ) ?? []
  );
}

const isSpace = (token: string): boolean => /^\s+$/.test(token);

/** How much two paragraphs share, 0..1: twice the common words over all their words (whitespace not counted). */
export function wordSimilarity(before: string, after: string): number {
  const a = tokenizeWords(before).filter((w) => !isSpace(w));
  const b = tokenizeWords(after).filter((w) => !isSpace(w));
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length * b.length > WORD_DIFF_CELLS) return 0;
  const common = lcsScript(a, b).filter((op) => op.kind === "same").length;
  return (2 * common) / (a.length + b.length);
}

export interface WordChange {
  kind: "same" | "add" | "del";
  text: string;
}

/** The words of one paragraph against its successor, adjacent runs of one kind merged — what an inline `<del>` / `<ins>` rendering draws. */
export function diffWords(before: string, after: string): WordChange[] {
  const a = tokenizeWords(before);
  const b = tokenizeWords(after);
  const out: WordChange[] = [];
  const push = (kind: WordChange["kind"], text: string) => {
    if (text === "") return;
    const last = out[out.length - 1];
    if (last !== undefined && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  if (a.length * b.length > WORD_DIFF_CELLS) {
    push("del", before);
    push("add", after);
    return out;
  }
  for (const op of lcsScript(a, b)) {
    push(op.kind, op.kind === "add" ? b[op.j]! : a[op.i]!);
  }
  return out;
}

/** Two paragraphs this alike are one paragraph edited, shown with its words changed inline; less alike, a removal and an addition. */
export const REPLACE_SIMILARITY = 0.5;

/**
 * One section's paragraphs against the approved revision's. `same` / `add` / `replace` name a
 * paragraph of the head by index (it renders as the head renders it); `del` carries the text
 * that is gone. Within each run of changes, removed and added paragraphs are paired in order,
 * and a pair at least REPLACE_SIMILARITY alike becomes one `replace` with its word diff.
 */
export type ParagraphChange =
  | { kind: "same"; index: number }
  | { kind: "add"; index: number }
  | { kind: "del"; text: string }
  | { kind: "replace"; index: number; before: string; words: WordChange[] };

export function diffParagraphs(
  before: readonly string[],
  after: readonly string[],
): ParagraphChange[] {
  const out: ParagraphChange[] = [];
  let dels: number[] = [];
  let adds: number[] = [];
  const flush = () => {
    const pairs = Math.max(dels.length, adds.length);
    for (let k = 0; k < pairs; k++) {
      const d = dels[k];
      const a = adds[k];
      if (d !== undefined && a !== undefined) {
        if (wordSimilarity(before[d]!, after[a]!) >= REPLACE_SIMILARITY) {
          out.push({
            kind: "replace",
            index: a,
            before: before[d]!,
            words: diffWords(before[d]!, after[a]!),
          });
          continue;
        }
      }
      if (d !== undefined) out.push({ kind: "del", text: before[d]! });
      if (a !== undefined) out.push({ kind: "add", index: a });
    }
    dels = [];
    adds = [];
  };
  for (const op of lcsScript(before, after)) {
    if (op.kind === "same") {
      flush();
      out.push({ kind: "same", index: op.j });
    } else if (op.kind === "del") dels.push(op.i);
    else adds.push(op.j);
  }
  flush();
  return out;
}

/**
 * The body as it reads with the changes since the approved revision inline: every section of
 * the head, each with the approved revision's section of the same heading (null: the section
 * is new), and each section the head no longer has, placed after the section it followed.
 * A section keeps its heading across revisions; a renamed one reads as removed + added.
 */
export type InlineSection =
  | { kind: "current"; section: ProposalSection; before: ProposalSection | null }
  | { kind: "removed"; section: ProposalSection };

export function inlineSections(
  before: readonly ProposalSection[],
  after: readonly ProposalSection[],
): InlineSection[] {
  const taken = new Map<number, number>(); // index in before → index in after
  after.forEach((section, j) => {
    const i = before.findIndex((s, k) => s.heading === section.heading && !taken.has(k));
    if (i >= 0) taken.set(i, j);
  });
  // A removed section follows the head section its nearest surviving predecessor became.
  const removedAfter = new Map<number, ProposalSection[]>(); // -1 = before everything
  let anchor = -1;
  before.forEach((section, i) => {
    const j = taken.get(i);
    if (j !== undefined) {
      anchor = j;
      return;
    }
    const list = removedAfter.get(anchor) ?? [];
    list.push(section);
    removedAfter.set(anchor, list);
  });
  const oldOf = new Map<number, ProposalSection>();
  for (const [i, j] of taken) oldOf.set(j, before[i]!);
  const out: InlineSection[] = [];
  for (const s of removedAfter.get(-1) ?? []) out.push({ kind: "removed", section: s });
  after.forEach((section, j) => {
    out.push({ kind: "current", section, before: oldOf.get(j) ?? null });
    for (const s of removedAfter.get(j) ?? []) out.push({ kind: "removed", section: s });
  });
  return out;
}

/**
 * One row of a list (the scope, the tests) as it reads with the changes since the approved
 * revision marked in place: kept as it was, added, removed (the approved revision's entry), or
 * the same entry with another value (`before` is what it was).
 */
export type EntryChange<T> =
  | { change: "same"; entry: T }
  | { change: "added"; entry: T }
  | { change: "removed"; entry: T }
  | { change: "changed"; entry: T; before: T };

/**
 * The head's entries against the approved revision's, in the head's order. Entries are paired
 * by `key` (first unpaired match, so a repeated key pairs in order); a pair `equal` says differ
 * is `changed`. An entry the head no longer has stays where it stood: after the head entry its
 * nearest surviving predecessor became, or first when nothing before it survived.
 */
export function diffEntries<T>(
  before: readonly T[],
  after: readonly T[],
  key: (entry: T) => string,
  equal: (a: T, b: T) => boolean,
): EntryChange<T>[] {
  const taken = new Map<number, number>(); // index in before → index in after
  const oldOf = new Map<number, T>(); // index in after → its approved entry
  after.forEach((entry, j) => {
    const k = key(entry);
    const i = before.findIndex((b, n) => !taken.has(n) && key(b) === k);
    if (i < 0) return;
    taken.set(i, j);
    oldOf.set(j, before[i]!);
  });
  const removedAfter = new Map<number, T[]>(); // -1 = before everything
  let anchor = -1;
  before.forEach((entry, i) => {
    const j = taken.get(i);
    if (j !== undefined) {
      anchor = j;
      return;
    }
    const list = removedAfter.get(anchor) ?? [];
    list.push(entry);
    removedAfter.set(anchor, list);
  });
  const out: EntryChange<T>[] = [];
  const pushRemoved = (at: number) => {
    for (const entry of removedAfter.get(at) ?? []) out.push({ change: "removed", entry });
  };
  pushRemoved(-1);
  after.forEach((entry, j) => {
    const old = oldOf.get(j);
    if (old === undefined) out.push({ change: "added", entry });
    else if (equal(old, entry)) out.push({ change: "same", entry });
    else out.push({ change: "changed", entry, before: old });
    pushRemoved(j);
  });
  return out;
}

/** The scope against the approved revision's: an entry is its file; its kind, rename source and name pattern are its value. */
export function diffScope<T extends { file: string; kind: string; from?: string; name?: string }>(
  before: readonly T[],
  after: readonly T[],
): EntryChange<T>[] {
  return diffEntries(
    before,
    after,
    (e) => e.file,
    (a, b) => a.kind === b.kind && a.from === b.from && a.name === b.name,
  );
}

/** The tests against the approved revision's: a test is its file and name pattern (one file may carry several); kind, group and description are its value. */
export function diffTests<
  T extends { file: string; name?: string; kind: string; group: string; description: string },
>(before: readonly T[], after: readonly T[]): EntryChange<T>[] {
  return diffEntries(
    before,
    after,
    (t) => `${t.file}\u0000${t.name ?? ""}`,
    (a, b) => a.kind === b.kind && a.group === b.group && a.description === b.description,
  );
}

/** Every row unchanged: what the lists render when no approved revision is being compared. */
export function unchangedEntries<T>(entries: readonly T[]): EntryChange<T>[] {
  return entries.map((entry) => ({ change: "same", entry }));
}

/** Whether the page has a diff to show: an approval stands for an older revision than the head, and the proposal is open again. */
export function revisedAfterApproval(detail: {
  status: ProposalStatus;
  revision: number;
  approvedRevision: number | null;
}): boolean {
  return (
    detail.approvedRevision !== null &&
    detail.approvedRevision < detail.revision &&
    (detail.status === "ready" || detail.status === "drafting")
  );
}

/** The order when the server sends no declared groups (one older than the declaration). */
export const DEFAULT_TEST_GROUP_ORDER: readonly string[] = ["unit", "integration", "e2e", "bench"];

/** How many rows a test group shows before the rest fold behind "Show N more". */
export const TEST_GROUP_FOLD = 12;

/**
 * The tests list as the page shows it: one bucket per group, in the declared order with each
 * declared group's description; a group used by the revision but no longer declared follows,
 * alphabetically, flagged `undeclared` (the next publish must move it). Without a declaration
 * (an older server) the four usual groups lead and nothing is flagged. Rows keep their order
 * inside a group (a removed test goes to the group it had).
 */
export function groupTests<T>(
  tests: readonly T[],
  groupOf: (test: T) => string,
  declared?: readonly { id: string; description: string }[],
): { group: string; tests: T[]; description?: string; undeclared: boolean }[] {
  const byGroup = new Map<string, T[]>();
  for (const t of tests) {
    const group = groupOf(t);
    const bucket = byGroup.get(group);
    if (bucket === undefined) byGroup.set(group, [t]);
    else bucket.push(t);
  }
  const order = declared?.map((d) => d.id) ?? DEFAULT_TEST_GROUP_ORDER;
  const rank = (g: string): number => {
    const i = order.indexOf(g);
    return i === -1 ? order.length : i;
  };
  return [...byGroup.keys()]
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((group) => {
      const description = declared?.find((d) => d.id === group)?.description;
      return {
        group,
        tests: byGroup.get(group) ?? [],
        ...(description !== undefined ? { description } : {}),
        undeclared: declared !== undefined && description === undefined,
      };
    });
}
