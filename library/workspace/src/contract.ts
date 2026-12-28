/**
 * The workspace domain's mechanism: what a node may require, declared apart from what
 * implements it. The workspace-files-service module's WorkspaceFilesService implements it.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { WorkspaceFilesResponse, WorkspaceSearchResponse, WorkspaceTrouble } from "./types.js";

export interface WorkspaceFileContent {
  data: Buffer;
  fileName: string;
  contentType: string;
  /**
   * Which kind of scriptable document this is, or false. Both kinds would execute scripts if
   * a browser rendered them as a same-origin document, but they need different inline
   * handling: `"html"` falls back to plain text, while `"svg"` keeps its real type so an
   * `<img>` can render it (an image never runs the SVG's scripts) and is served with a
   * sandbox CSP so a direct navigation to it stays inert. See the file-content routes.
   */
  scriptable: "html" | "svg" | false;
  /** True when a bounded preview returned only the beginning of the file. */
  truncated?: boolean;
  /** The file's version at the moment it was read — the service module's `fileVersion` computes it. */
  version: string;
}

/**
 * A file opened for a streamed download: what a read reports, minus the bytes, plus the size —
 * all taken from one open handle, so the length a response promises and the bytes it streams
 * describe the same file even when an Agent rewrites the path meanwhile.
 */
export interface WorkspaceFileStream {
  fileName: string;
  contentType: string;
  /** The file's version at the moment it was opened (see WorkspaceFileContent). */
  version: string;
  size: number;
  /**
   * Streams bytes `start` to `end`, both inclusive, and closes the handle when the stream ends,
   * fails or is cancelled. Called at most once.
   */
  stream(start: number, end: number): ReadableStream<Uint8Array>;
  /** Closes the handle without streaming (a refused range). Safe to call after `stream`. */
  close(): Promise<void>;
}

export interface WorkspaceFileReadOptions {
  /** Return at most this many bytes. Used for bounded text previews. */
  maxBytes?: number;
}

/** One existing file from a batch existence check, with the time it was last written. */
export interface WorkspaceFileStat {
  /** The path as it was asked for, not its canonical form. */
  rel: string;
  mtimeMs: number;
}

/** WorkspaceFiles: the mechanism WorkspaceFilesService implements. */
@Interface()
export abstract class WorkspaceFiles {
  abstract trouble(workspace: string): Promise<WorkspaceTrouble | null>;
  abstract statExisting(workspace: string, rels: string[]): Promise<string[]>;
  abstract statExistingWithMtime(workspace: string, rels: string[]): Promise<WorkspaceFileStat[]>;
  abstract list(workspace: string, rel: string): Promise<WorkspaceFilesResponse>;
  abstract read(
    workspace: string,
    rel: string,
    options?: WorkspaceFileReadOptions,
  ): Promise<WorkspaceFileContent>;
  abstract openRead(workspace: string, rel: string): Promise<WorkspaceFileStream>;
  abstract write(
    workspace: string,
    rel: string,
    data: Buffer<ArrayBufferLike>,
    ifVersion?: string,
  ): Promise<string>;
  abstract create(workspace: string, rel: string, kind: "file" | "dir"): Promise<void>;
  abstract move(workspace: string, from: string, to: string, ifVersion?: string): Promise<void>;
  abstract remove(workspace: string, rel: string, ifVersion?: string): Promise<void>;
  abstract search(workspace: string, q: string): Promise<WorkspaceSearchResponse>;
  abstract resolvePath(workspace: string, rel: string): Promise<string>;
}
