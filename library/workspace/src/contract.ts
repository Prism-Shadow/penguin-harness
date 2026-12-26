/**
 * The workspace domain's mechanism: what a node may require, declared apart from what
 * implements it. The workspace-files-service module's WorkspaceFilesService implements it.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type {
  WorkspaceFileContent,
  WorkspaceFileReadOptions,
  WorkspaceFileStat,
  WorkspaceFileStream,
  WorkspaceFilesResponse,
  WorkspaceSearchResponse,
  WorkspaceTrouble,
} from "./types.js";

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
