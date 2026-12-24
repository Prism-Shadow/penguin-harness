/**
 * The one question every control of this page goes through before it stores anything: does what is
 * asked for hold an Agent less than what is in force? The columns, the sandbox's switch, the table,
 * the temporary folder, the hidden paths and a backend's own page all store through the settings
 * form, which asks here (permission-guard.tsx).
 *
 * What is in force is what the server answered to the last save, kept in the entry itself; not what
 * new conversations were last read to start with, which can still be on its way.
 *
 * A field this file doesn't know counts as looser, so a new one is asked about until it is sorted
 * here (packages/server/test/agent-permissions.test.ts holds the list against the shipped ones).
 */
import type { PluginConfigEntry } from "@prismshadow/penguin-server/api";
import { tableDraftOf } from "../../plugin-config-draft";
import { confines, loosened, type Loosened, type Start } from "./permissions";

type Values = Readonly<Record<string, unknown>>;
type Entry = Pick<PluginConfigEntry, "name" | "configuration" | "values">;

/** What a change lets through. */
export interface Looser {
  /**
   * By the list's permissions. `free`: everything from now on, over a default that can't be told;
   * `unknown`: the default before or after can't be told.
   */
  level: Loosened | "free" | "unknown" | null;
  /** Paths that were hidden and are not in the list any more. */
  unmasked: string[];
  /** The temporary folders, closed until now, can be written. */
  temp: boolean;
  /** Windows drives, hidden until now, can be read. */
  drives: boolean;
  /** Another program is to do the holding. */
  holder: string | null;
}

/** What a field has to do with what an Agent may do. */
type Kind = "level" | "masks" | "temp" | "drives" | "holder" | "none";

/** Every field of the sandbox and of the backends shipped with the app. */
export const FIELDS: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  sandbox: {
    enabled: "level",
    presets: "level",
    defaultPreset: "level",
    writableTemp: "temp",
    maskPaths: "masks",
  },
  "sandbox-bwrap": { runner: "holder", probeTimeoutSeconds: "none" },
  "sandbox-seatbelt": { runner: "holder" },
  "sandbox-dsh": {},
  "sandbox-wsl": {
    exposeWindowsDrives: "drives",
    distro: "holder",
    // What is inside the distro, not what it is held to.
    base: "none",
    packages: "none",
    mirror: "none",
  },
};

const FREE: Start = {
  mode: "danger-full-access",
  network: "open",
  approval: "allow-all",
  hidesPaths: false,
  closedTemp: false,
  refused: false,
};

const pathsOf = (values: Values): string[] =>
  Array.isArray(values.maskPaths)
    ? values.maskPaths.filter((p): p is string => typeof p === "string")
    : [];

/** What new conversations start with under `values`; null where they name no preset of the table. */
export function startUnder({ configuration }: Entry, values: Values): Start | null {
  if (values.enabled !== true) return FREE;
  const table = configuration.properties.presets;
  if (table === undefined || typeof values.defaultPreset !== "string") return null;
  const { rows, added } = tableDraftOf(table, values.presets);
  const row = rows[values.defaultPreset] ?? added[values.defaultPreset];
  if (row === undefined) return null;
  const level = { mode: row.mode, network: row.network } as Pick<Start, "mode" | "network">;
  const held = confines(level);
  return {
    ...level,
    approval: row.approvalMode as Start["approval"],
    hidesPaths: held && pathsOf(values).length > 0,
    closedTemp: held && level.mode !== "danger-full-access" && values.writableTemp === false,
    refused: false,
  };
}

/** What `update` of `entry` lets through that `entry` as stored holds; null for nothing at all. */
export function looser(entry: Entry, update: Values): Looser | null {
  const was = entry.values;
  const now: Values = { ...was, ...update };
  const kinds = new Set(
    Object.keys(update).map((name): Kind | "unsorted" => FIELDS[entry.name]?.[name] ?? "unsorted"),
  );
  const out: Looser = { level: null, unmasked: [], temp: false, drives: false, holder: null };
  if (kinds.has("level")) {
    const from = startUnder(entry, was);
    // The paths have a line of their own.
    const to = startUnder(entry, { ...now, maskPaths: was.maskPaths });
    if (from === null) out.level = to === FREE ? "free" : "unknown";
    else if (to === null) out.level = from === FREE ? null : "unknown";
    else {
      const what = loosened(from, to);
      if (Object.values(what).some((w) => (Array.isArray(w) ? w.length > 0 : w))) out.level = what;
    }
  }
  if (kinds.has("unsorted")) out.level = "unknown";
  if (kinds.has("masks")) {
    const left = new Set(pathsOf(now));
    out.unmasked = pathsOf(was).filter((path) => !left.has(path));
  }
  out.temp = kinds.has("temp") && was.writableTemp === false && now.writableTemp !== false;
  out.drives =
    kinds.has("drives") && was.exposeWindowsDrives !== true && now.exposeWindowsDrives === true;
  for (const [name, value] of Object.entries(update)) {
    if (FIELDS[entry.name]?.[name] !== "holder" || value === (was[name] ?? null)) continue;
    if (typeof value === "string" && value !== "") out.holder = value;
  }
  const { level, unmasked, temp, drives, holder } = out;
  return level === null && unmasked.length === 0 && !temp && !drives && holder === null
    ? null
    : out;
}
