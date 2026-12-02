/**
 * electron-builder afterPack hook: conditionally stages (and prunes) PRFC-0027 featured plugin
 * backing packages inside each desktop bundle's `plugins/` prefix so every platform & architecture
 * installer carries only its own native backing packages before signing and notarization.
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

module.exports = async function stageDesktopFeaturedPlugins(context) {
  const appDir = resolveAppDir(context);
  const prefixDir = path.join(appDir, "plugins");
  if (!fs.existsSync(prefixDir)) return;

  const repoRoot = path.resolve(__dirname, "..", "..", "..");
  const modUrl = pathToFileURL(path.join(repoRoot, "scripts", "lib", "featured-plugins.mjs")).href;
  const { desktopTargetEnv, stageFeaturedPluginsForTarget } = await import(modUrl);

  const targetEnv = desktopTargetEnv(context.electronPlatformName, context.arch);
  const sourcesDir = process.env.PENGUIN_FEATURED_PLUGINS_DIR || null;
  const requireFeatured =
    process.env.PENGUIN_REQUIRE_FEATURED_PLUGINS === "1" ||
    process.env.PENGUIN_REQUIRE_FEATURED_PLUGINS === "true";

  await stageFeaturedPluginsForTarget({
    prefixDir,
    targetEnv,
    sourcesDir,
    require: requireFeatured,
    log: (line) => console.log(`[featured-plugins] ${line}`),
  });
};
