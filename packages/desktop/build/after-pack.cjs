// electron-builder takes one afterPack hook; each step here decides by platform whether it runs.
const pluginDeps = require("./plugin-deps.cjs");
const workbenchFiles = require("./workbench-files.cjs");
const windowsProgramInventory = require("./windows-program-inventory.cjs");

module.exports = async function afterPack(context) {
  await pluginDeps(context);
  await workbenchFiles(context);
  await windowsProgramInventory(context);
};
