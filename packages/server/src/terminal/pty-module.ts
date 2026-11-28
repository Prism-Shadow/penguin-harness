/**
 * Moved to the terminals domain package (@prismshadow/penguin-library-terminal/pty-module,
 * terminals restack S17). Re-exported so the server's existing importers keep their spelling —
 * with the pushed assets' unpacking this server binds: the library's reads take the unpacker
 * explicitly, and a caller on the old path passes none, so the shim supplies the server's own
 * (`unpackedAssetsDir`) and a pushed archive is unpacked before it is required, as it always
 * was here.
 */
import { unpackedAssetsDir } from "../hmr/asset-archives.js";
import {
  loadNodePty as libraryLoadNodePty,
  loadNodePtyFrom,
  nodePtySources as libraryNodePtySources,
  loadedNodePtyDir,
} from "@prismshadow/penguin-library-terminal/pty-module";
import type {
  LoadedNodePty,
  NodePty,
  NodePtySource,
  UnpackAssets,
} from "@prismshadow/penguin-library-terminal/pty-module";

export { loadNodePtyFrom, loadedNodePtyDir };
export type { LoadedNodePty, NodePty, NodePtySource, UnpackAssets };

/**
 * The sources a platform instance tries, in order (see the module doc). `assets` comes from
 * the hmr capability; `argv1` is the process entry. The pushed build's node-pty is unpacked
 * from its archive first, with this server's unpacker.
 */
export function nodePtySources(
  assets?: () => string | null,
  argv1: string | undefined = process.argv[1],
  unpackAssets: UnpackAssets = unpackedAssetsDir,
): NodePtySource[] {
  return libraryNodePtySources(assets, argv1, unpackAssets);
}

/**
 * Resolves node-pty once per platform instance. `assets` comes from the kernel's node
 * context; a runtime that published no assets simply leaves that source unused. The pushed
 * build's node-pty is unpacked from its archive first, with this server's unpacker.
 */
export function loadNodePty(assets?: () => string | null, unpackAssets?: UnpackAssets): NodePty {
  return libraryLoadNodePty(assets, unpackAssets ?? unpackedAssetsDir);
}
