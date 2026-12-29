/** A plugin's README, read from the package on a server and never from npm. */
import { useEffect, useState } from "react";
import {
  getLibraryPluginReadme,
  getPluginReadme,
  ApiError,
} from "@prismshadow/penguin-web/internal";
import { type ModulePart, type PluginRow } from "./plugin-groups";

/** What the About section shows under the description. */
export type ReadmeState =
  | { kind: "loading" }
  | { kind: "text"; text: string }
  /** The package is not on this server, so there is no README here to read. */
  | { kind: "after-install" }
  | { kind: "none" };

/**
 * Whether a server module's package is on this server, where its README can be read: shipped
 * with the build, or listed here and loaded — or tried and failed, which still means installed.
 */
export function moduleOnThisServer(part: ModulePart): boolean {
  return (
    part.shipped ||
    part.state === "active" ||
    part.state === "pending" ||
    part.state === "failed" ||
    part.state === "disabled"
  );
}

/**
 * The README the About section shows: a server module's from the registry route (read from the
 * package on this server, so one not here says so without asking), a library plugin's from the
 * library route of the server `machineId` names (null: this one), where a 404 means it ships none.
 */
export function usePluginReadme(row: PluginRow, machineId: string | null): ReadmeState {
  // The index lists packages of Agent content too. Once downloaded, their README is the library's,
  // though no server module was ever turned on.
  const part =
    row.library !== undefined && row.module?.state === "none" && !row.module.shipped
      ? undefined
      : row.module;
  const here = part === undefined || moduleOnThisServer(part);
  const [state, setState] = useState<ReadmeState>(
    here ? { kind: "loading" } : { kind: "after-install" },
  );
  const specifier = part?.specifier;
  const name = row.library?.name;
  useEffect(() => {
    // Installing or removing from the sheet's own footer moves the package on or off this
    // server while the sheet is open.
    if (!here) {
      setState({ kind: "after-install" });
      return;
    }
    setState({ kind: "loading" });
    let cancelled = false;
    const read =
      specifier !== undefined
        ? getPluginReadme(specifier, machineId).then((res) => res.readme)
        : name !== undefined
          ? getLibraryPluginReadme(name, machineId).then(
              (res) => res.readme,
              (e: unknown) => {
                if (e instanceof ApiError && e.status === 404) return null;
                throw e;
              },
            )
          : Promise.resolve(null);
    read.then(
      (text) => {
        if (!cancelled) setState(text === null ? { kind: "none" } : { kind: "text", text });
      },
      () => {
        // A readme that cannot be read is not the sheet's failure: the description stands.
        if (!cancelled) setState({ kind: "none" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [here, specifier, name, machineId]);
  return state;
}
