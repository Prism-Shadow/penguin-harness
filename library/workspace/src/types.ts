/**
 * The workspace domain's browser-safe wire DTOs: Files panel list/search/write/move/create/stat,
 * directory picker shapes, and directory-skill discovery shapes.
 */
import type { IconRef } from "@prismshadow/penguin-library-http/types";

/** Workspace file entry (Files tab). */
export interface WorkspaceFileEntry {
  name: string;
  kind: "dir" | "file";
  sizeBytes: number;
  mtime: string;
}

export interface WorkspaceFilesResponse {
  /** Requested relative path ("" = Workspace root). */
  path: string;
  entries: WorkspaceFileEntry[];
}

/**
 * Write one Workspace file whole (the Upload button, a drop, and the Files panel's editor). A
 * write answers 204 with the written file's version in `ETag` — the marker the next conditional
 * write of the same file carries, so an editor can keep editing after a save.
 */
export interface FilesWriteRequest {
  /** The entire file, base64-encoded (≤14MB decoded). */
  dataBase64: string;
  /**
   * Write precondition: the version marker the caller read off this file's `ETag` on
   * `GET files/content`. The server compares it against the file's state immediately
   * before writing and answers 409 `file_changed` — having written nothing — when they
   * differ, which is what stops the editor's save from quietly dropping what the Agent
   * wrote during the turn. Omitted by a caller that read no version (an upload creates or
   * replaces unconditionally); that absence, not a sentinel value, is what says there was
   * no prior version to match.
   */
  ifVersion?: string;
}

/** Move or rename one Workspace file or folder (the Files panel's context menu). */
export interface FilesMoveRequest {
  /** Source path, relative to the Workspace root. */
  from: string;
  /** Destination path, relative to the Workspace root. Its parent directory is created when missing. */
  to: string;
  /**
   * Move precondition, read exactly like {@link FilesWriteRequest.ifVersion}: the marker the
   * caller got from this file's `ETag` on `GET files/content`, which the file must still
   * carry. It differs on only one point — the marker guards the **source**. The destination
   * has none, because the caller never read it, which is why an occupied destination is
   * refused with 409 `target_exists` rather than overwritten.
   *
   * A directory `from` takes none, and one sent with it is a 400: a directory carries no
   * single version marker, so no precondition can be stated for it. A folder moves whole and
   * unconditionally — nothing is lost that way, since whatever the Agent wrote into it meanwhile
   * moves with it — and is refused only when the destination is occupied or lies inside it.
   */
  ifVersion?: string;
}

/**
 * Create one empty text file or one folder in a Workspace (the Files panel's New menu). Missing
 * parent directories are created as a write creates them. Anything already at `path` — a file,
 * a folder or a link — is refused with 409 `target_exists` and nothing is written.
 */
export interface FilesCreateRequest {
  /** The new entry's path, relative to the Workspace root. */
  path: string;
  kind: "file" | "dir";
}

/**
 * One Workspace search match. `kind`, `sizeBytes` and `mtime` are named and typed exactly as
 * {@link WorkspaceFileEntry} names them: a hit is drawn by the same row renderer as a tree
 * entry, and it can only render identically if it carries the same fields.
 */
export interface WorkspaceSearchHit {
  /** Workspace-relative, "/"-separated, with no leading "./" (a tree entry's `name` is only its last segment). */
  path: string;
  kind: "dir" | "file";
  sizeBytes: number;
  mtime: string;
}

export interface WorkspaceSearchResponse {
  /** Shallowest first, then directories before files, then by name — the order the breadth-first walk produced. */
  hits: WorkspaceSearchHit[];
  /**
   * A cap stopped the walk (200 hits, or 20000 directory entries visited), so this is a
   * partial list. Breadth-first is what makes that degrade well: the hits that survive
   * truncation are the shallowest ones, not the ones that happened to be enumerated first.
   */
  truncated: boolean;
}

/** Batch file existence check (message file cards only list files that actually exist). */
export interface FilesStatRequest {
  /** Paths relative to the Workspace root (≤100 items, each ≤512 characters). */
  paths: string[];
}

export interface FilesStatResponse {
  /** Confirmed existing paths (regular files within bounds), preserving request order and deduplicated; out-of-bounds and resolution failures count as non-existent. */
  existing: string[];
  /** Why the Workspace itself can't be used, and the Session can't go on in it; absent when it can. */
  workspaceTrouble?: WorkspaceTrouble;
}

/** Core's (workspace-access.ts): deleted, not to be read, or on a drive that isn't connected. */
export type WorkspaceTrouble = "missing" | "locked" | "unplugged";

/**
 * One Skill found in a picked directory: structurally matches `SkillMetadataItem` (from
 * `@prismshadow/penguin-library-plugin/types`) plus which layout it came from, declared locally
 * to avoid a `workspace -> plugin -> session -> workspace` dependency cycle.
 */
export interface DirectorySkillItem {
  /** Skill directory name (the identity key for install / uninstall / Prompt addressing). */
  name: string;
  description: string;
  /** Short description for frontend display (frontmatter short_description, optional; falls back to description if missing). */
  shortDescription?: string;
  shortDescriptionZh?: string;
  /** The `icon.<ext>` in the skill's directory, served at `GET …/dir-skills/icon`. */
  icon?: IconRef;
  /** The skill's own dated version (`YYYY.MM.DD.N`, frontmatter version; legacy `YYYY-MM-DD.N` is accepted and returned unchanged); empty string when absent or malformed. */
  version: string;
  /** The npm version of the plugin the skill came with; absent for directory-discovered skills. */
  pluginVersion?: string;
  /** `.agents/skills` or `.claude/skills` — shown so the origin of an offered Skill is visible. */
  source: string;
}

export interface DirectorySkillsResponse {
  /** Absolute path that was scanned (realpath). */
  path: string;
  /** Installable Skills found under the directory's Skill layouts; empty when it carries none. */
  skills: DirectorySkillItem[];
}

/** Server directory browsing (the Workspace picker): starts from the home directory by default, can navigate up to the root. */
export interface DirEntryInfo {
  name: string;
  /** Absolute path of this entry (a folder's can be submitted directly as a Workspace). */
  path: string;
  /**
   * `file` for anything that is not a folder (a symlink counts as what it points to). Absent
   * means a folder: a machine listed over ssh reports folders only.
   */
  kind?: "dir" | "file";
  /** Last modification, epoch milliseconds; absent when unknown (listings over ssh, an entry stat could not reach). */
  mtime?: number;
  /** Hidden by the machine's own rules beyond the dot-name convention (Windows hidden/system attribute). */
  hidden?: true;
}
/** A storage location the machine offers beside its folders: a Windows drive, a macOS volume, a Linux root or mount. */
export interface DirLocation {
  /** Absolute path it opens (`C:\\`, `/`, `/Volumes/USB`, `/media/me/USB`, `/mnt/c`). */
  path: string;
  kind: "drive" | "removable" | "network" | "optical" | "volume" | "root";
  /** The machine's own name for it (volume label, volume name, share `\\nas\media`, WSL `C:`); absent when none. */
  label?: string;
}
/** The platform's standard folders as that machine resolves them; only those that exist. */
export interface DirStandardFolders {
  desktop?: string;
  documents?: string;
  downloads?: string;
  pictures?: string;
}
export interface DirListResponse {
  /** Absolute path of the current directory (realpath). */
  path: string;
  /** Absolute path of the parent directory; null when already at the root. */
  parent: string | null;
  /** Entries sorted by name, hidden ones included (the picker drops them). */
  entries: DirEntryInfo[];
  /** The listed machine's `process.platform`; absent for a machine listed over ssh. */
  platform?: string;
  /** Home request with `places=1` only. */
  standardFolders?: DirStandardFolders;
  /** Home request with `places=1` only, in the order the sidebar lists them. */
  locations?: DirLocation[];
}
