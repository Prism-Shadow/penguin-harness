/** What the store of the conversation list holds and what can be done with it (sessions-store.ts). */
import type {
  SessionBackgroundTasks,
  SessionCategoryCounts,
  SessionInfo,
  SessionStatus,
  SessionUnsaved,
} from "@prismshadow/penguin-server/api";
import type { StreamPosition } from "../lib/session-grouping";
import type { ListFailure } from "./project";
import type { Source, StreamAsk } from "./session-pages";

/** What a search over every server came back with. */
export interface SearchOutcome {
  /** The machines that did not answer or are out of reach, and null for this server. */
  missing: Source[];
}

/** The server's fields that come with a run status: read or unread, and settled or never run. */
export type LiveRowFields = Pick<SessionInfo, "lastActiveAt" | "hasTrace">;

/** One change the server announced. */
export interface ListingChange {
  kind: "archived" | "unarchived" | "deleted";
  sessionId: string;
  projectId: string;
}

type ByAgent<T> = ReadonlyMap<string, T>;

/** Everything that is read for one Project. A group is a path on a machine (workspaceGroupKey). */
export interface ListedRows {
  sessions: SessionInfo[];
  /** pageKey → how far that stream was read; a key is there once its first page is. */
  pageState: ReadonlyMap<string, StreamPosition>;
  countsByAgent: ByAgent<SessionCategoryCounts>;
  workspaceCountsByAgent: ByAgent<Readonly<Record<string, SessionCategoryCounts>>>;
  /** Each group's newest `createdAt`, every conversation counted: the picker's "recently used". */
  workspaceLatestByAgent: ByAgent<Readonly<Record<string, string>>>;
  /** The same of the active ones: places a group before any of its rows is there. */
  workspaceLatestActiveByAgent: ByAgent<Readonly<Record<string, string>>>;
}

/** What the pages can do with the list. */
export interface SessionActs {
  reload: () => Promise<void>;
  /** The next page of each stream, or the first; of one Workspace group when given. */
  loadMoreFor: (agentIds: string[], workspaceGroup?: string) => Promise<void>;
  /** `loadMoreFor` for many groups, in one request a server. */
  loadGroups: (groups: readonly StreamAsk[]) => Promise<void>;
  /**
   * Reads a list to its end, and again on each reload until `releaseRest`. Resolves to whether
   * every server answered; the rows read stay either way.
   */
  loadRestFor: (agentIds: string[], workspaceGroup?: string) => Promise<boolean>;
  releaseRest: (agentIds: string[], workspaceGroup?: string) => void;
  /**
   * Holds every conversation whose title matches, on every server, loaded or not, until
   * `endSearch`. Nothing lands after `signal`.
   */
  searchFor: (query: string, signal?: AbortSignal) => Promise<SearchOutcome>;
  endSearch: () => void;
  /** Holds a conversation just made, or the one the chat page looked up. */
  add: (session: SessionInfo) => void;
  /** Takes out one that was deleted here. */
  remove: (sessionId: string) => void;
  /**
   * A Workspace group was archived whole on the server: its rows and its counted share go in one
   * update. Those in `kept` came in since and stay active.
   */
  archiveGroup: (groupKey: string, kept?: readonly string[]) => void;
  /** Puts the answer to a change in the row's place. */
  replace: (session: SessionInfo) => void;
  /** The open conversation's own stream has no `row` to give, the user channel has. */
  setStatus: (sessionId: string, status: SessionStatus, row?: LiveRowFields) => void;
  setTitle: (sessionId: string, title: string) => void;
}

export interface SessionsStoreState extends ListedRows, SessionActs {
  projectId: string | null;
  agentIds: string[];
  /** The machines this server holds a connection to; their rows are in the list too. */
  machineIds: string[];
  /** The Project's other machines: their rows come from the cache. */
  offlineMachineIds: string[];
  /** Of `machineIds`, the ones that gave the last round no answer, and those still being asked. */
  silentMachineIds: string[];
  askingMachineIds: string[];
  /** Rounds whose machine answers are all in. */
  listRound: number;
  /** machineId → that machine's own Agents, which this server has never heard of. */
  agentIdsByMachine: Readonly<Record<string, string[]>>;
  /** Ids known to be deleted: no answer read before brings one back, and no page looks one up. */
  deletedSessionIds: ReadonlySet<string>;
  /**
   * The last run status heard of each Session, held here or not: company mode shows Sessions this
   * list never reads. Not for one Project; empty after a resync.
   */
  liveStatuses: ReadonlyMap<string, SessionStatus>;
  /** No list of this Project yet. A list read again stays as it is, or its pages would go blank. */
  loading: boolean;
  /** This server answered about none of the Agents, and there is no list yet. */
  failure: ListFailure | null;
  /** A conversation was made, here or elsewhere; `source` said so. */
  addCreated: (session: SessionInfo, source: Source) => void;
  noteListingChange: (change: ListingChange) => void;
  /**
   * A Session that no page holds has run: it is above every cursor now, so no page will bring it.
   * One lookup does, and the row joins if it is one of the person's own.
   */
  adoptLiveSession: (
    sessionId: string,
    source: Source,
    status: SessionStatus,
    row: LiveRowFields,
  ) => Promise<void>;
  setBackgroundTasks: (sessionId: string, tasks: SessionBackgroundTasks | undefined) => void;
  setPendingApprovals: (sessionId: string, count: number) => void;
  /** Whether the disk refuses the Trace; undefined once all of it is saved. */
  setUnsaved: (sessionId: string, unsaved: SessionUnsaved | undefined) => void;
}
