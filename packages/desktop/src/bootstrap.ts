/**
 * A repeat launch only needs the profile and the lock. Load the server, updater and browser
 * integrations in the first process alone. The lock must use the same userData directory as
 * the browser, including a Windows installation whose profile the installer moved.
 */
import path from "node:path";
import { app, dialog } from "electron";
import { installedWindowsDataLocation } from "@prismshadow/penguin-core";
import { appIdentity, resolveProfile } from "./app-identity.js";
import { DesktopLaunch } from "./launch.js";

const profile = resolveProfile({ argv: process.argv, isPackaged: app.isPackaged });
const identity = appIdentity(profile);
app.setName(identity.name);
if (process.platform === "win32") app.setAppUserModelId(identity.appUserModelId);

try {
  if (profile === "release" && process.platform === "win32") {
    const base = installedWindowsDataLocation();
    if (base) {
      const directory = path.join(base, "desktop");
      app.setPath("userData", directory);
      app.setPath("sessionData", directory);
    }
  }
  if (!app.requestSingleInstanceLock()) {
    app.quit();
  } else {
    const launch = new DesktopLaunch(process.argv, process.platform);
    app.on("second-instance", (_event, argv) => launch.secondInstance(argv));
    const shell: typeof import("./main.js") = await import(
      new URL("./desktop-shell.js", import.meta.url).href
    );
    shell.startDesktop(launch);
  }
} catch (error) {
  dialog.showErrorBox(app.name, error instanceof Error ? error.message : String(error));
  app.exit(1);
}
