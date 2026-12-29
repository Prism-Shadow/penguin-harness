/** A Workbench on disk and the smallest interface table it compiles against. */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { IfaceTable } from "@prismshadow/penguin-core/kernel";
import type { IfaceAsk } from "../src/build.js";
import type { BuildsHost } from "../src/builds.js";

export const HOST = "penguin#WorkbenchHost";
export const MAIN = "penguin#WorkbenchMain";
const any = { data: "unknown" } as const;
export const TABLE = {
  ifaces: {
    [HOST]: {
      name: "WorkbenchHost",
      methods: { log: { params: [any], returns: { void: true } } },
      slots: {},
    },
    [MAIN]: {
      name: "WorkbenchMain",
      methods: { handle: { params: [any], returns: { promise: any } } },
      slots: {},
    },
  },
  types: {},
} as unknown as IfaceTable;

/** What a Workbench asks that names no interface. */
export const NOTHING: IfaceAsk = { questions: [], extraKeys: [], platform: TABLE };

export const index = (text: string) => `/// <reference no-default-lib="true" />
/// <reference lib="es2022" />
import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export const said = ${JSON.stringify(text)};
export default {
  modules: { Workbench: { create: () => ({ api: { main: { handle: async () => null } } }) } },
} satisfies WorkbenchPackage;
`;

/** Makes an Agent's directory with the Workbench `desk` in it; `made` collects what to delete. */
export async function agentWith(source: string, made: string[]) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "workbench-builds-"));
  made.push(root);
  const dir = path.join(root, "agent_state", "workbenches", "desk");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "package.json"), '{ "name": "desk", "type": "module" }');
  await fs.writeFile(path.join(dir, "index.ts"), source);
  return { root, dir };
}

export const hostFor = (root: string, over: Partial<BuildsHost> = {}): BuildsHost => ({
  assets: () => null,
  platform: () => TABLE,
  keys: [HOST, MAIN],
  web: () => ({ kind: "dir", dir: root }),
  now: () => new Date(0),
  log: () => undefined,
  ...over,
});
