/**
 * The account-data mechanism: what a user keeps on the server that is too large for the
 * free-form ui_prefs document — the custom background image.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";

/** A user's stored background image. */
export interface StoredBackgroundImage {
  image: string;
  imageId: string;
}

/** BackgroundImageStore: the mechanism BackgroundImagesRepo implements. */
@Interface()
export abstract class BackgroundImageStore {
  abstract get(userId: string): StoredBackgroundImage | null;
  abstract set(userId: string, image: StoredBackgroundImage): void;
  abstract clear(userId: string): void;
}
