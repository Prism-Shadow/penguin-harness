/** One scene, once, on one checkout: `scene-process.mjs <checkout> <scene> <scratch>`. Prints its metrics as JSON. */
import { openLab } from "./lab.mjs";
import { scenes } from "./scenes.mjs";

const [tree, scene, scratch] = process.argv.slice(2);
// The driver holds the other end of stdin: when it is gone, this scene is nobody's.
process.stdin.on("end", () => process.exit(1)).resume();
const lab = await openLab(tree, scratch);
const metrics = await scenes[scene](lab);
await lab.close();
// The scene is over: what it may have left running is its finding, not a reason to wait.
process.stdout.write(JSON.stringify(metrics), () => process.exit(0));
