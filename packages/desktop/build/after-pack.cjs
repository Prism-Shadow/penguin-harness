// electron-builder takes one afterPack hook; each step here decides by platform whether it runs.
const runtimeAfterPack = require("../../../library/runtime/electron/build/after-pack.cjs");
const pluginDeps = require("./plugin-deps.cjs");

module.exports = async function afterPack(context) {
  await pluginDeps(context);
  await runtimeAfterPack(context);
};
