const windowsProgramInventory = require("./windows-program-inventory.cjs");

module.exports = async function afterPack(context) {
  await windowsProgramInventory(context);
};
