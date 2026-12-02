// electron-builder takes one afterPack hook; each step here decides by platform whether it runs.
const featuredPlugins = require("./featured-plugins.cjs");
const windowsProgramInventory = require("./windows-program-inventory.cjs");

module.exports = async function afterPack(context) {
  await featuredPlugins(context);
  await windowsProgramInventory(context);
};
