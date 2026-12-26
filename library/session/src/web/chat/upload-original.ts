/**
 * "Upload original images": whether the composer sends a picked image at original quality
 * instead of its normalized copy (lib/attachment-tray image-plan.ts says what each means). Off
 * by default. A preference of the account (`ui_prefs.uploadOriginalImages`), cached in this
 * browser under `penguin.uploadOriginalImages` for the composer's first render
 * (lib/account-sync); switched from the "+" menu's settings rows, where a click commits it.
 */
import { useEffect, useState } from "react";
import {
  UPLOAD_ORIGINAL_KEY,
  subscribeAccountApplied,
  writeCached,
} from "@prismshadow/penguin-web/internal";
import type { ImageQuality } from "@prismshadow/penguin-web/internal";

/** The cached choice; anything but an explicit on — absent, unknown, unreadable — is off. */
export function readUploadOriginal(storage?: Pick<Storage, "getItem">): boolean {
  try {
    return (storage ?? localStorage).getItem(UPLOAD_ORIGINAL_KEY) === "1";
  } catch {
    return false;
  }
}

/** How images picked now are sent, given the choice. */
export function imageQualityOf(original: boolean): ImageQuality {
  return original ? "original" : "normalized";
}

/**
 * The choice and its setter. A choice is cached here and carried to the account; when the
 * account's values replace the cache (a sign-in, another browser's choice on reload), the
 * composer follows.
 */
export function useUploadOriginal(): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(() => readUploadOriginal());
  useEffect(() => subscribeAccountApplied(() => setOn(readUploadOriginal())), []);
  const choose = (next: boolean) => {
    setOn(next);
    try {
      writeCached(UPLOAD_ORIGINAL_KEY, next ? "1" : "0");
    } catch {
      // Storage refused: the choice holds for this composer and is not kept.
    }
  };
  return [on, choose] as const;
}
