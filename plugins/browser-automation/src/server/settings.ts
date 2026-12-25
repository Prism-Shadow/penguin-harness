/**
 * The built-in browser's settings: for now its homepage, the page a new tab opens when it is
 * given no address and the toolbar's Home button goes to.
 *
 * Stored in the host's root `Config` (`server_settings` under `builtinBrowser.homepage`) rather
 * than a plugin-private JSON file, so across a hot swap both generations read the same backing
 * store without per-plugin file sprawl. If a legacy `<root>/builtin-browser/settings.json`
 * exists on disk from an older build and `Config` has no value yet, it is migrated once into
 * `Config` and removed.
 */
import fs from "node:fs";
import path from "node:path";
import type { BuiltinBrowserSettings } from "@prismshadow/penguin-server/api";

/** Root-scope `Config` key holding the built-in browser homepage (`string | null`). */
export const BUILTIN_BROWSER_HOMEPAGE_KEY = "builtinBrowser.homepage";

/** Narrow slice of `penguin#Config` used by {@link SettingsStore}. */
export interface BuiltinBrowserConfigPort {
  get(key: string): unknown;
  update(key: string, value: unknown): Promise<void>;
}

/** Legacy standalone settings path migrated on first read when present. */
export function legacySettingsFile(root: string): string {
  return path.join(root, "builtin-browser", "settings.json");
}

/** Creates an isolated in-memory config port for unit tests without a host `Config` service. */
export function memoryBrowserConfigPort(): BuiltinBrowserConfigPort {
  const values = new Map<string, unknown>();
  return {
    get: (key) => values.get(key),
    update: async (key, value) => {
      if (value === undefined) values.delete(key);
      else values.set(key, value);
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

export class SettingsStore {
  /** Writes run one after another, so the one asked for last is the one the store keeps. */
  private writing: Promise<unknown> = Promise.resolve();
  private legacyChecked = false;

  constructor(
    private readonly config: BuiltinBrowserConfigPort,
    private readonly legacyFile?: string,
    private readonly log: (line: string) => void = () => {},
  ) {}

  async read(): Promise<BuiltinBrowserSettings> {
    const stored = this.config.get(BUILTIN_BROWSER_HOMEPAGE_KEY);
    if (stored !== undefined) {
      return { homepage: storedHomepage(stored) };
    }
    if (this.legacyFile !== undefined && !this.legacyChecked) {
      this.legacyChecked = true;
      const migrated = await this.migrateLegacyFile(this.legacyFile);
      if (migrated !== undefined) {
        return { homepage: migrated };
      }
    }
    return { homepage: null };
  }

  private async migrateLegacyFile(file: string): Promise<string | null | undefined> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fs.promises.readFile(file, "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        this.log(
          `builtin browser: the settings could not be read, using the defaults: ${String(err)}`,
        );
      }
      return undefined;
    }
    const fields = typeof parsed === "object" && parsed !== null ? parsed : {};
    const homepage = storedHomepage((fields as { homepage?: unknown }).homepage);
    await this.config.update(BUILTIN_BROWSER_HOMEPAGE_KEY, homepage);
    await fs.promises.rm(file, { force: true }).catch(() => undefined);
    return homepage;
  }

  /** Replaces the settings with `settings`, already checked by the caller. */
  write(settings: BuiltinBrowserSettings): Promise<BuiltinBrowserSettings> {
    const saved: BuiltinBrowserSettings = { homepage: settings.homepage };
    const done = this.writing.then(async () => {
      this.legacyChecked = true;
      await this.config.update(BUILTIN_BROWSER_HOMEPAGE_KEY, saved.homepage);
      if (this.legacyFile !== undefined) {
        await fs.promises.rm(this.legacyFile, { force: true }).catch(() => undefined);
      }
      return saved;
    });
    this.writing = done.catch(() => undefined);
    return done;
  }
}
