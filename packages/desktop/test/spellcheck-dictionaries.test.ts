/**
 * Where the spell checker's dictionaries come from (src/spellcheck-dictionaries.ts).
 *
 * - Every session the app makes — the window's, the updater's, one per browser partition — is
 *   given the same address on our own release server before anything else can use it, and a file
 *   name appended to it is a file of that folder.
 */
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { OSS_ORIGIN } from "../src/update-source.js";
import { setSpellcheckDictionarySource } from "../src/spellcheck-dictionaries.js";

describe("the spell checker's dictionaries", () => {
  it("come from our own server in every session the app creates", () => {
    const app = new EventEmitter();
    setSpellcheckDictionarySource(app);
    const asked = ["window", "updater", "browser"].map(() => {
      let base = "";
      app.emit("session-created", {
        setSpellCheckerDictionaryDownloadURL: (url: string) => {
          base = url;
        },
      });
      return new URL(`${base}en-us-10-1.bdic`);
    });
    for (const url of asked) {
      expect(url.origin).toBe(OSS_ORIGIN);
      expect(url.pathname.endsWith("/en-us-10-1.bdic")).toBe(true);
      expect(url.href).toBe(asked[0]!.href);
    }
  });
});
