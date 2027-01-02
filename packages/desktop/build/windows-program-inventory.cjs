// The uninstaller carries its own immutable list of program files. A later file
// in the same directory belongs to its creator and must survive uninstall.
const fs = require("node:fs/promises");
const path = require("node:path");

const ELEVATE_HELPER = "resources\\elevate.exe";

function shouldIncludeElevateHelper(packager, targets) {
  if (packager?.info?.framework?.isCopyElevateHelper === false) return false;
  const nsisTarget = Array.isArray(targets)
    ? targets.find((target) => target?.name === "nsis" || target?.name === "nsis-web")
    : undefined;
  if (Array.isArray(targets) && targets.length > 0 && !nsisTarget) return false;
  const options = nsisTarget?.options ?? packager?.config?.nsis;
  if (options?.packElevateHelper === false && options?.perMachine !== true) return false;
  return true;
}

async function collectWindowsProgramFiles({ appOutDir, packager, targets }) {
  const files = [];
  async function list(directory) {
    for (const entry of await fs.readdir(path.join(appOutDir, directory), {
      withFileTypes: true,
    })) {
      const relative = path.join(directory, entry.name);
      if (entry.isDirectory()) await list(relative);
      else if (entry.isFile()) files.push(relative.split(path.sep).join("\\"));
      else throw new Error(`Unsupported Windows program file: ${relative}`);
    }
  }
  await list("");
  // electron-builder v26 injects resources/elevate.exe into the NSIS archive after
  // afterPack finishes and defers copying it into appOutDir until build finalization.
  if (
    shouldIncludeElevateHelper(packager, targets) &&
    !files.some((file) => file.toLowerCase() === ELEVATE_HELPER)
  ) {
    files.push(ELEVATE_HELPER);
  }
  return files.sort();
}

async function inventory(context) {
  if (context.electronPlatformName !== "win32") return;
  const files = await collectWindowsProgramFiles(context);
  const cache = path.join(__dirname, "generated");
  await fs.mkdir(cache, { recursive: true });
  const inventoryFile = path.join(cache, "program-files.txt");
  await fs.writeFile(inventoryFile, files.join("\n"), "utf8");
  console.info(`Wrote ${files.length} Windows program files to ${inventoryFile}`);
}

inventory.collectWindowsProgramFiles = collectWindowsProgramFiles;

module.exports = inventory;
