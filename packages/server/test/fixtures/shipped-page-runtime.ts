/**
 * A Web App's page runtime for a test of a shipped workbench whose pages draw with the component
 * kit. The server loads a workbench only when its pages compile, and a test of its handler has no
 * built Web App to compile them against. So React's types are the installed ones, and every name
 * the pages import from the kit and its companions exists and takes anything: whether they use the
 * kit rightly is what the browser specs see, which run on the built Web App.
 */
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "../../../..");
const webRequire = createRequire(path.join(REPO, "packages/web/package.json"));
const LOOSE = ["@prismshadow/penguin-kit", "lucide-react", "recharts"];
/** What a loose part's props may be; the function in it gives a page's callbacks their types. */
const LOOSE_TYPES = `type Loose = object | string | number | bigint | boolean | null | undefined
  | ((...args: any[]) => any) | Loose[] | { [name: string]: Loose };
interface LooseProps { [name: string]: Loose }
`;

/** The names that `sources` import from `module`. */
function namesFrom(module: string, sources: string): string[] {
  const imports = sources.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g);
  const names = [...imports]
    .filter((match) => match[2] === module)
    .flatMap((match) => match[1]!.split(","))
    .map((name) => name.trim().replace(/^type\s+|\s+as\s.*$/g, ""));
  return [...new Set(names)].filter(Boolean).sort();
}

/** Writes the Web App's files under `root` and returns them (a `webDist`); `ui` is the pages' folder. */
export async function webDistForShippedPage(root: string, ui: string): Promise<string> {
  const web = path.join(root, "web-dist");
  const runtime = path.join(web, "workbench-runtime");
  const write = async (rel: string, text: string | object) => {
    const file = path.join(runtime, rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof text === "string" ? text : JSON.stringify(text));
  };
  const pages = (await fs.readdir(ui, { recursive: true })).filter((f) => /\.tsx?$/.test(f));
  const sources = (
    await Promise.all(pages.map((file) => fs.readFile(path.join(ui, file), "utf8")))
  ).join("\n");

  for (const name of ["react", "react-dom"]) {
    const from = await fs.realpath(path.dirname(webRequire.resolve(`@types/${name}/package.json`)));
    await fs.cp(from, path.join(runtime, "types/node_modules/@types", name), { recursive: true });
    if (name === "react") {
      const css = await fs.realpath(path.join(from, "../../csstype"));
      await fs.cp(css, path.join(runtime, "types/node_modules/csstype"), { recursive: true });
    }
  }
  for (const name of LOOSE) {
    const dir = `kit-types/node_modules/${name}`;
    await write(`${dir}/package.json`, {
      name,
      type: "module",
      exports: { ".": { types: "./index.d.ts" } },
    });
    const declared = namesFrom(name, sources).map((one) =>
      /^[A-Z]/.test(one)
        ? `export declare const ${one}: (props: LooseProps) => any;\nexport type ${one} = any;`
        : `export declare const ${one}: any;`,
    );
    await write(`${dir}/index.d.ts`, [LOOSE_TYPES, ...declared, "export {};"].join("\n"));
  }
  await write("classes/theme.css", "@theme default { --spacing: 0.25rem; }");
  await write("classes/kit.css", "");
  await write("classes/candidates.json", []);
  await write("classes/icons.json", { names: {}, drawings: {} });
  const file = (name: string) => [name, `${name.replaceAll(/\W+/g, "-")}.js`];
  await write("manifest.json", {
    version: "0.0.0-loose",
    imports: Object.fromEntries(
      ["react", "react/jsx-runtime", "react-dom", "react-dom/client"].map(file),
    ),
    stylesheet: "ui.css",
    types: "types",
    kit: {
      imports: Object.fromEntries([...LOOSE, "react-dom/client"].map(file)),
      parts: {},
      needs: {},
      icons: "make-icon.js",
      stylesheet: "kit.css",
      types: "kit-types",
      classes: "classes",
      hash: "1",
    },
  });
  return web;
}
