/**
 * The Session listing rule and the source a Session reads as — every piece computed on
 * each read from the Session's own facts, so nothing on disk is ever rewritten to move a
 * Session between lists. Shared by the server's list paths and the trace service's
 * Agent-panel listing. Moved from the trace domain package (services+http+cli restack
 * S14, which needed the rule at runtime); the trace package re-exports it unchanged.
 */
import { isPageSource, type SessionSource } from "@prismshadow/amsp";
import type { SessionCategory } from "@prismshadow/penguin-library-trace";
import type { SessionRow } from "./repos/sessions.js";
import type { SessionAttachment } from "./session.js";

/**
 * What a Session's Trace head records as its source: one of the sources, or `null` for a head
 * written before the source was required, which records none.
 */
export type RecordedSource = SessionSource | null;

/**
 * A Session's source, from what its Trace head records and the client its index row names.
 * A recorded source is the answer. A head that records none was written before the source was
 * required, when company mode's desk and ticket Sessions recorded none either; the organization
 * runtime stamps those rows `client = "org"`, so such a row reads as `company`, and every other
 * one as `user`, the reading core's `normalizeSessionSource` gives a missing source.
 */
export function readRecordedSource(
  recorded: RecordedSource,
  client: SessionRow["client"],
): SessionSource {
  if (recorded !== null) return recorded;
  // compat(0.3.0): a head from before the source was required. It goes with core's missing →
  // `user` branch (see normalizeSessionSource), and a one-time rewrite of old heads, if that is
  // what replaces it, writes `company` for these rows.
  return client === "org" ? "company" : "user";
}

/**
 * The source of a Session that has not run yet, read from its index row. Its session_meta is
 * written by its first run, so once the process that created it is gone nothing on disk names
 * its source. These clients are written by the server alone, each for one source: the organization
 * runtime opens only company Sessions under its `org` client (a desk opened at a hire can wait
 * days for its first run; the children its Sessions spawn run, and so record their own source,
 * at once); the Agent API and Workbench host open only their respective sources under
 * `api` and `workbench` clients. Such a row reads
 * as that source, and the loader rebuilds it as one. Any other row stays unclassified until its
 * first run records a source.
 */
export function unrunSource(client: SessionRow["client"]): SessionSource | undefined {
  if (client === "org") return "company";
  if (client === "workbench") return "workbench";
  return client === "api" ? "api" : undefined;
}

/**
 * The sources a program opens a Session for — the Agent API, a scheduled task's new-Session
 * run, `penguin run`, a workbench — which the listing rule lists as background conversations
 * unless the user keeps them.
 */
export const BACKGROUND_SOURCES: ReadonlySet<SessionSource> = new Set([
  "api",
  "schedule",
  "cli",
  "workbench",
]);

/**
 * Whether a program opened the Session (`BACKGROUND_SOURCES`), a Workbench page's id included: the
 * set holds the kinds, and a page's id is a value of its own that no set can enumerate.
 */
export function isBackgroundSource(source: SessionSource | undefined): boolean {
  return source !== undefined && (BACKGROUND_SOURCES.has(source) || isPageSource(source));
}

/**
 * The request header a server that adopted this one as a machine sends with every call it makes
 * here (its `/server/<id>` proxy and its own calls): the time it adopted this server, ISO.
 */
export const ADOPTED_AT_HEADER = "x-penguin-adopted-at";

/**
 * Who is reading a list, as far as the listing rule cares: a server that adopted this one as a
 * machine at `adoptedAt` (read from {@link ADOPTED_AT_HEADER}), or anyone else (`{}`).
 */
export interface ListingView {
  adoptedAt?: string;
}

/** The view a request asks for: its adoption time when the header carries a valid one. */
export function listingViewOf(header: string | undefined): ListingView {
  if (header === undefined || !Number.isFinite(Date.parse(header))) return {};
  return { adoptedAt: header };
}

/**
 * A Session's source as the reader sees it. To a server that adopted this one, a Session created
 * here before it did — a person's, or one whose source is not read yet — reads as `cli`: nobody
 * opened it through that server, so it is listed like any other task a program ran here (in the
 * background until kept). Every other reader, and every other Session, sees the source as recorded. Nothing
 * is stored: this server's own pages and CLI see what they always saw.
 */
export function sourceSeenBy(
  source: SessionSource | undefined,
  createdAt: string,
  view: ListingView | undefined,
): SessionSource | undefined {
  if (view?.adoptedAt === undefined) return source;
  if (source !== undefined && source !== "user") return source;
  return Date.parse(createdAt) < Date.parse(view.adoptedAt) ? "cli" : source;
}

/** The two marks on a Session's row the listing rule reads (SessionRow.archivedAt / keptAt). */
export interface ListingMarks {
  archivedAt: string | null;
  keptAt: string | null;
}

/** A row's marks, with the optional fields of an older-shaped row read as unset. */
export function listingMarksOf(row: {
  archivedAt?: string | null;
  keptAt?: string | null;
}): ListingMarks {
  return { archivedAt: row.archivedAt ?? null, keptAt: row.keptAt ?? null };
}

/**
 * Where a Session is listed — the listing rule, computed on every read, so nothing on disk is
 * ever rewritten to move a Session between lists:
 *
 * - none for a `company` Session (company mode's own views list it: a desk, a ticket's
 *   sessions) and for a `subagent` Session (its parent's Agent panel opens it), whatever their
 *   marks;
 * - `archived` when the user archived it;
 * - `background` when a program opened it (BACKGROUND_SOURCES) and the user has not kept it;
 * - `active` otherwise — a person's conversation, a kept background Session, and a row whose
 *   Trace has not been read yet.
 *
 * The Web App reads the answer off the rows it holds (`SessionInfo.category`), so server
 * filtering and client rendering never disagree.
 */
export function listCategory(
  source: SessionSource | undefined,
  marks: ListingMarks,
): SessionCategory | null {
  if (source === "company" || source === "subagent") return null;
  if (marks.archivedAt !== null) return "archived";
  if (isBackgroundSource(source) && marks.keptAt === null) {
    return "background";
  }
  return "active";
}

/**
 * A Session's state from where it is listed, its source and whether a waiting command holds it
 * (the platform library's session-holds.ts). The one place the three states are decided: a background
 * conversation stays `detached` after its run has ended, so that a program can go on with it.
 */
export function sessionAttachment(
  category: SessionCategory | null,
  source: SessionSource | undefined,
  held: boolean,
): SessionAttachment {
  if (category === "archived") return "archived";
  if (source === "company") return "detached";
  return category === "background" && !held ? "detached" : "attached";
}
