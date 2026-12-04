/**
 * Signed Electron Runtime application entrypoint.
 * Ships inside `library/runtime/electron` (and reused by `packages/desktop`):
 * invokes `runElectronRuntimeBootstrap` so `library/bootloader/electron` can be upgraded
 * externally as pure JS without replacing Electron, while bundling `library/bootloader/electron`
 * as the out-of-the-box default.
 */
import os from "node:os";
import { app } from "electron";
import { resolveRoot } from "@prismshadow/penguin-core";
import {
  desktopDataRoot,
  resolveProfile,
} from "@prismshadow/penguin-library-bootloader-electron/app-identity";
import { startElectronBootloader } from "@prismshadow/penguin-library-bootloader-electron/main";
import { runElectronRuntimeBootstrap } from "./bootstrap.js";

void runElectronRuntimeBootstrap({
  dataRoot: desktopDataRoot({
    envHome: process.env.PENGUIN_HOME,
    profile: resolveProfile({ argv: process.argv, isPackaged: app.isPackaged }),
    homedir: os.homedir(),
    releaseRoot: resolveRoot,
  }),
  fallbackStart: startElectronBootloader,
});
