/**
 * electron-builder afterPack hook: every file of a shipped workbench reaches the app as it is here.
 *
 * electron-builder has a list of its own of what an app needn't carry, every `*.d.ts` on it, and
 * nothing in `files` brings those back. A workbench is source: it is compiled on the machine it is
 * opened on, unless what it was packed with fits, and that goes by its bytes. Without a declaration
 * of its own it neither fits nor compiles, and its page is an error message.
 */
const fs = require("node:fs");
const path = require("node:path");
const { resolveAppDir } = require("./plugin-deps.cjs");

const DESKTOP = path.resolve(__dirname, "..");
/** Where plugin packages lie, in this package and in the app made of it. */
const PLACES = ["node_modules", "plugins/node_modules", "dist/release-library"];

const foldersIn = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((name) => fs.statSync(path.join(dir, name)).isDirectory())
    : [];

/** The `workbenches/` of the plugin packages under `root`, by their paths in it. */
function workbenchFolders(root) {
  return PLACES.flatMap((place) =>
    foldersIn(path.join(root, place)).flatMap((name) =>
      name.startsWith("@")
        ? foldersIn(path.join(root, place, name)).map((child) => `${place}/${name}/${child}`)
        : [`${place}/${name}`],
    ),
  )
    .map((dir) => `${dir}/workbenches`)
    .filter((dir) => fs.existsSync(path.join(root, dir)));
}

/** The files under `dir`, by their paths in it. */
function filesOf(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== ".DS_Store")
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .sort();
}

/** The files of the app's workbenches that aren't what `desktop` has, by their paths in the app. */
function unlikeWorkbenchFiles(app, desktop = DESKTOP) {
  const same = (one, two) =>
    fs.existsSync(two) && fs.readFileSync(one).equals(fs.readFileSync(two));
  return workbenchFolders(app).flatMap((dir) =>
    filesOf(path.join(desktop, dir))
      .map((file) => path.join(dir, file))
      .filter((file) => !same(path.join(desktop, file), path.join(app, file))),
  );
}

/** Lays them into the app, and says which. */
function completeWorkbenches(app, desktop = DESKTOP) {
  const files = unlikeWorkbenchFiles(app, desktop);
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.copyFileSync(path.join(desktop, file), path.join(app, file));
  }
  return files;
}

module.exports = async function workbenchFiles(context) {
  const files = completeWorkbenches(resolveAppDir(context));
  if (files.length > 0) console.log(`[workbench-files] laid into the app: ${files.join(", ")}`);
};
module.exports.completeWorkbenches = completeWorkbenches;
module.exports.unlikeWorkbenchFiles = unlikeWorkbenchFiles;
