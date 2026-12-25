/**
 * The built-in browser's settings: for now its homepage, the page a new tab opens when it is
 * given no address and the toolbar's Home button goes to.
 *
 * Stored in the host's SQLite `server_settings` table (`Settings` under `builtinBrowser.homepage`)
 * rather than a plugin-private JSON file, so across a hot swap both generations read the same
 * backing store without per-plugin file sprawl. If a legacy `<root>/builtin-browser/settings.json`
 * exists on disk from an older build and `server_settings` has no row yet, it is migrated once
 * into `Settings` (serialized with writes so an acknowledged PUT is never overwritten) and removed.
 */
import fs from "node:fs";
import path from "node:path";
import type { BuiltinBrowserSettings } from "@prismshadow/penguin-server/api";

/** SQLite `server_settings` key holding the JSON-encoded built-in browser homepage (`string | null`). */
export const BUILTIN_BROWSER_HOMEPAGE_KEY = "builtinBrowser.homepage";

/** Narrow slice of `penguin#Settings` used by {@link SettingsStore}. */
export interface BuiltinBrowserSettingsPort {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** Legacy standalone settings path migrated on first read when present. */
export function legacySettingsFile(root: string): string {
  return path.join(root, "builtin-browser", "settings.json");
}

/** Creates an isolated in-memory settings port for unit tests without a host `Settings` repo. */
export function memoryBrowserSettingsPort(): BuiltinBrowserSettingsPort {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      values.set(key, value);
    },
  };
}

/** A web page with a host, as the store may hold one; anything else means no homepage. */
function storedHomepage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== ""
    ? url.href
    : null;
}

function parseStoredHomepage(raw: string): string | null {
  try {
    return storedHomepage(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export class SettingsStore {
  /** Writes and one-time legacy migration serialize on one queue so a PUT is never clobbered. */
  private writing: Promise<unknown> = Promise.resolve();
  private legacyChecked = false;
  private migrating: Promise<BuiltinBrowserSettings> | null = null;

  constructor(
    private readonly settings: BuiltinBrowserSettingsPort,
    private readonly legacyFile?: string,
    private readonly log: (line: string) => void = () => {},
  ) {}

  async read(): Promise<BuiltinBrowserSettings> {
    const raw = this.settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY);
    if (raw !== null) {
      return { homepage: parseStoredHomepage(raw) };
    }
    if (this.legacyFile !== undefined && !this.legacyChecked) {
      if (this.migrating === null) {
        const file = this.legacyFile;
        const job = this.writing.then(() => this.migrateLegacyFile(file));
        this.writing = job.catch(() => undefined);
        this.migrating = job.finally(() => {
          if (this.migrating === job) this.migrating = null;
        });
      }
      return this.migrating;
    }
    return { homepage: null };
  }

  private async migrateLegacyFile(file: string): Promise<BuiltinBrowserSettings> {
    const existingBefore = this.settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY);
    if (existingBefore !== null) {
      this.legacyChecked = true;
      return { homepage: parseStoredHomepage(existingBefore) };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fs.promises.readFile(file, "utf8"));
    } catch (err) {
      this.legacyChecked = true;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        this.log(
          `builtin browser: the settings could not be read, using the defaults: ${String(err)}`,
        );
      }
      const after = this.settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY);
      return { homepage: after !== null ? parseStoredHomepage(after) : null };
    }
    this.legacyChecked = true;
    // Re-check inside the serialized queue in case a concurrent PUT already wrote a value.
    const existingAfter = this.settings.get(BUILTIN_BROWSER_HOMEPAGE_KEY);
    if (existingAfter !== null) {
      await fs.promises.rm(file, { force: true }).catch(() => undefined);
      return { homepage: parseStoredHomepage(existingAfter) };
    }
    const fields = typeof parsed === "object" && parsed !== null ? parsed : {};
    const homepage = storedHomepage((fields as { homepage?: unknown }).homepage);
    this.settings.set(BUILTIN_BROWSER_HOMEPAGE_KEY, JSON.stringify(homepage));
    await fs.promises.rm(file, { force: true }).catch(() => undefined);
    return { homepage };
  }

  /** Replaces the settings with `settings`, already checked by the caller. */
  write(settings: BuiltinBrowserSettings): Promise<BuiltinBrowserSettings> {
    const saved: BuiltinBrowserSettings = { homepage: settings.homepage };
    const done = this.writing.then(async () => {
      this.legacyChecked = true;
      this.settings.set(BUILTIN_BROWSER_HOMEPAGE_KEY, JSON.stringify(saved.homepage));
      if (this.legacyFile !== undefined) {
        await fs.promises.rm(this.legacyFile, { force: true }).catch(() => undefined);
      }
      return saved;
    });
    this.writing = done.catch(() => undefined);
    return done;
  }
}
