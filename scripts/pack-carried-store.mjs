/** The server package beside this store supplies app-plugins when bootstrap lays it into Home. */
import path from "node:path";
import { writePushedBuild } from "../packages/server/dist/pushed-build.js";
import { buildImage } from "./deploy.mjs";

const out = process.argv[2];
if (!out) throw new Error("usage: node scripts/pack-carried-store.mjs <hmr-dir>");
const { body } = await buildImage();
await writePushedBuild(path.resolve(out), body(), new Date(0));
