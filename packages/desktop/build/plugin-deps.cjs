/**
 * electron-builder afterPack hook: syncs PRFC-0027 conditional `ifaces.json#deps` inside each
 * desktop bundle's `plugins/` prefix so every platform & architecture installer carries only its
 * own target packages before signing and notarization.
 */
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function resolveAppDir(context) {
  if (context.electronPlatformName === "darwin") {
    const appName = context.packager.appInfo.productFilename;
    return path.join(context.appOutDir, `${appName}.app`, "Contents", "Resources", "app");
  }
  return path.join(context.appOutDir, "resources", "app");
}

module.exports = async function syncDesktopPluginDeps(context) {
  const appDir = resolveAppDir(context);
  const prefixDir = path.join(appDir, "plugins");
  if (!fs.existsSync(prefixDir)) return;

  const repoRoot = path.resolve(__dirname, "..", "..", "..");
  const modUrl = pathToFileURL(path.join(repoRoot, "scripts", "lib", "plugin-deps.mjs")).href;
  const { desktopTargetEnv, syncTargetPluginDeps } = await import(modUrl);

  const targetEnv = desktopTargetEnv(context.electronPlatformName, context.arch);
  const tarballsDir = process.env.PENGUIN_PLUGIN_TARBALLS || null;

  await syncTargetPluginDeps({
    prefixDir,
    targetEnv,
    tarballsDir,
    log: (line) => console.log(`[plugin-deps] ${line}`),
  });
};
