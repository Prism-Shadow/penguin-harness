/**
 * Where Chromium's spell checker gets its dictionaries: our own release bucket.
 *
 * On Windows and Linux every session has a spell checker, and the first one to start without a
 * dictionary on disk (`userData/Dictionaries`) downloads the one for the system language — from
 * Google, unless it is told another address. macOS uses the system's checker and downloads
 * nothing. A dictionary our server does not have leaves the app without spell check until the
 * next launch tries again; nothing asks Google instead.
 *
 * The files are the ones of the Electron release in use, under their lower-case names
 * (scripts/spellcheck-dictionaries.mjs, the "Publish spell-check dictionaries" workflow).
 */
import type { Session } from "electron";
import { OSS_RELEASE_ROOT } from "./update-source.js";

/** The trailing slash is Electron's contract: the file name is appended as is. */
export const SPELLCHECK_DICTIONARY_URL = `${OSS_RELEASE_ROOT}/spellcheck-dictionaries/`;

/** Call before the app is ready: a session created earlier would already be asking Google. */
export function setSpellcheckDictionarySource(app: {
  on(event: "session-created", listener: (session: Session) => void): unknown;
}): void {
  app.on("session-created", (session) => {
    session.setSpellCheckerDictionaryDownloadURL(SPELLCHECK_DICTIONARY_URL);
  });
}
