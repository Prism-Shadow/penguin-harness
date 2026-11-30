/**
 * Moved to the machines domain package (@prismshadow/penguin-library-machine/shipped-image,
 * machines restack S16). Re-exported so the server's existing importers keep their spelling —
 * with the store writer this server binds: the library's `ShippedImage` takes the writer
 * explicitly, and a caller on the old path passes none, so the shim supplies the server's own
 * (`writePushedBuild`) and the old constructor keeps laying the body down.
 */
import { writePushedBuild } from "../hmr/pushed-build.js";
import { ShippedImage as LibraryShippedImage } from "@prismshadow/penguin-library-machine/shipped-image";
import type { MachineBuildWriter } from "@prismshadow/penguin-library-machine/ports";

/** The image an installed release lays down from the body its build shipped. */
export class ShippedImage extends LibraryShippedImage {
  constructor(
    /** `<root>/machines/release-image`. */
    dir: string,
    /** The release the image stands on: the program's own version. */
    baseVersion: string,
    /** The shipped body: `<program>/dist/install-image.gz`. */
    body: string,
    now: ConstructorParameters<typeof LibraryShippedImage>[3],
    /** The server's own store writer (hmr/pushed-build.ts); defaults to this server's. */
    writeBuild?: MachineBuildWriter | null,
  ) {
    super(dir, baseVersion, body, now, writeBuild ?? writePushedBuild);
  }
}
