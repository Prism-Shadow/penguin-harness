/**
 * Moved to the machines domain package (@prismshadow/penguin-library-machine/checkout-image,
 * machines restack S16). Re-exported so the server's existing importers keep their spelling —
 * with the store writer this server binds: the library's `CheckoutImage` takes the writer
 * explicitly, and a caller on the old path passes none, so the shim supplies the server's own
 * (`writePushedBuild`) and the old constructor keeps laying builds down.
 */
import { writePushedBuild } from "../hmr/pushed-build.js";
import {
  CheckoutImage as LibraryCheckoutImage,
  deployPacker,
  findCheckout,
  imageAssets,
} from "@prismshadow/penguin-library-machine/checkout-image";
import type {
  CheckoutBuild,
  CheckoutPacker,
} from "@prismshadow/penguin-library-machine/checkout-image";
import type { MachineBuildWriter } from "@prismshadow/penguin-library-machine/ports";

export { deployPacker, findCheckout, imageAssets };
export type { CheckoutBuild, CheckoutPacker };

/** Builds the install image of a server running from a checkout. */
export class CheckoutImage extends LibraryCheckoutImage {
  constructor(
    /** `<root>/machines/checkout-image`. */
    dir: string,
    /** The release a machine downloads under the image: the checkout's own VERSION. */
    baseVersion: string,
    pack: ConstructorParameters<typeof LibraryCheckoutImage>[2],
    now: ConstructorParameters<typeof LibraryCheckoutImage>[3],
    /** The server's own store writer (hmr/pushed-build.ts); defaults to this server's. */
    writeBuild?: MachineBuildWriter | null,
  ) {
    super(dir, baseVersion, pack, now, writeBuild ?? writePushedBuild);
  }
}
