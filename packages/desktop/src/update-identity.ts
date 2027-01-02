/**
 * The updater sends nothing that tells one installation from another.
 *
 * electron-updater gives each installation a random UUID for staged rollouts, keeps it in
 * `userData/.updaterId` and sends it as `x-user-staging-id` with every request it makes. This
 * product has no staged rollouts, so every installation sends the same value instead:
 * `requestHeaders` outranks the library's own header on every path — metadata, packages, block
 * maps and their redirects, whichever feed is set. The file gets that value too, so a random id
 * an earlier version left is gone from disk and the library never makes a new one.
 */
import fs from "node:fs";
import path from "node:path";

/** What every installation sends: the nil UUID, which the library accepts as an id. */
export const SHARED_INSTALL_ID = "00000000-0000-0000-0000-000000000000";

export function shareInstallId(
  updater: { requestHeaders: Record<string, unknown> | null },
  userDataDir: string,
  log: (line: string) => void,
): void {
  updater.requestHeaders = { ...updater.requestHeaders, "x-user-staging-id": SHARED_INSTALL_ID };
  try {
    fs.writeFileSync(path.join(userDataDir, ".updaterId"), SHARED_INSTALL_ID);
  } catch (err) {
    // The header above holds without the file.
    log(`.updaterId could not be written: ${String(err)}`);
  }
}
