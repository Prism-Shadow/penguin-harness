/**
 * The macOS form of the `penguin` install: a symlink at `link` (/usr/local/bin/penguin in the
 * app) pointing at the bundle's launcher. No Electron import — the caller passes the app's
 * path and the privileged retry — so the suite runs it against real temporary directories.
 *
 * The rule this module holds: the administrator prompt appears only when `elevate` is set,
 * which only an install the person asked for sets. A launch whose unprivileged write is
 * refused (on a Mac without Homebrew /usr/local/bin does not exist, and creating it needs
 * root) comes back `needs-permission`, and the page offers the install from there.
 */
import path from "node:path";
import { isVolatileAppLocation, syncSymlink } from "./cli-link.js";
import type { CliAttempt } from "./cli-link.js";

export interface DarwinLinkOptions {
  /** The packaged app's directory; its `bin/penguin` is what the link points at. */
  appPath: string;
  /** Where the link goes. */
  link: string;
  /** Replace a `penguin` this app did not write (the menu item, after the person confirmed). */
  force: boolean;
  /** Whether a refused write may be retried with administrator rights. */
  elevate: boolean;
  /** The privileged retry: create `link` → `desired` as root, rejecting when it did not happen. */
  escalate: (desired: string, link: string) => Promise<void>;
}

export async function attemptDarwinLink(opts: DarwinLinkOptions): Promise<CliAttempt> {
  const { appPath, link, force, elevate } = opts;
  if (isVolatileAppLocation(appPath, "darwin")) {
    return {
      ok: false,
      result: "deferred",
      detail: `The app is running from ${appPath}, which will not stay there. Move PenguinHarness to your Applications folder and open it from there; the command installs itself on that launch.`,
    };
  }
  const desired = path.join(appPath, "bin", "penguin");
  try {
    const synced = syncSymlink(link, desired, force);
    if (synced.action === "current") return { ok: true, result: "current", detail: synced.detail };
    if (synced.action === "skipped") return { ok: false, result: "foreign", detail: synced.detail };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "EACCES" && code !== "EPERM") {
      return { ok: false, result: "failed", detail: String(err) };
    }
    if (!elevate) {
      return {
        ok: false,
        result: "needs-permission",
        detail: `Creating ${link} needs administrator permission, so the launch left it alone. Use "Install 'penguin' Command…" in the application menu to install it.`,
      };
    }
    // The privileged retry the person asked for. The command's quoting is the generator's
    // job (launcher.ts adminSymlinkAppleScript): the bundle path comes off disk and may hold
    // an apostrophe.
    try {
      await opts.escalate(desired, link);
    } catch (escalated) {
      return {
        ok: false,
        result: "failed",
        declined: true,
        detail: `Administrator authorization was cancelled or failed, so ${link} was not created. Use "Install 'penguin' Command…" in the application menu to try again.\n${String(escalated)}`,
      };
    }
  }
  return {
    ok: true,
    result: "installed",
    detail: `${link} now points at the app's bundled CLI. Run 'penguin' from any terminal.`,
  };
}
