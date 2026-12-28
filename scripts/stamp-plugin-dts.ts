/** Stamps inline `/** @penguin <ns>#<Name> *\/` comments onto `packages/server/dist/plugin/index.d.ts`. */
import fs from "node:fs";
import path from "node:path";
import type ts from "typescript";
import { dtsKeyStampOf } from "../library/toolchain/src/gen-ifaces/namespace.js";
import {
  createNameResolvers,
  loadTypeScript,
  readInterfaceProject,
} from "../library/toolchain/src/gen-ifaces/project.js";

function stampPluginDts(): void {
  const tsMod = loadTypeScript();
  const names = createNameResolvers();
  const sourceEntry = path.resolve("src/plugin/index.ts");
  const distEntry = path.resolve("dist/plugin/index.d.ts");
  const ifacesPath = path.resolve("dist/ifaces.json");
  const distDir = path.dirname(ifacesPath);
  const table = JSON.parse(fs.readFileSync(ifacesPath, "utf8")) as {
    ifaces?: Record<string, unknown>;
    types?: Record<string, unknown>;
  };
  const knownIfaces = new Set(Object.keys(table.ifaces ?? {}));
  const knownTypes = new Set(Object.keys(table.types ?? {}));

  const inputs = readInterfaceProject(tsMod, [
    "tsconfig.ifaces.json",
    "../../tsconfig.ifaces.json",
  ]);
  const srcProg = tsMod.createProgram({
    rootNames: [...new Set([...inputs.rootNames, sourceEntry])],
    options: inputs.options,
  });
  const distProg = tsMod.createProgram({
    rootNames: [distEntry],
    options: {
      target: tsMod.ScriptTarget.ES2022,
      module: tsMod.ModuleKind.NodeNext,
      moduleResolution: tsMod.ModuleResolutionKind.NodeNext,
      noEmit: true,
      noLib: true,
      skipLibCheck: true,
      types: [],
    },
  });
  const srcChecker = srcProg.getTypeChecker();
  const distChecker = distProg.getTypeChecker();
  const srcSf = srcProg.getSourceFile(sourceEntry);
  const distSf = distProg.getSourceFile(distEntry);
  const srcMod = srcSf && srcChecker.getSymbolAtLocation(srcSf);
  const distMod = distSf && distChecker.getSymbolAtLocation(distSf);
  if (!srcMod || !distMod) {
    throw new Error(
      `stamp-plugin-dts: failed to resolve exports of ${sourceEntry} or ${distEntry}`,
    );
  }

  const dealias = (c: ts.TypeChecker, s: ts.Symbol) =>
    s.flags & tsMod.SymbolFlags.Alias ? c.getAliasedSymbol(s) : s;
  const insideDist = (file: string) => {
    const rel = path.relative(distDir, path.resolve(file));
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  };
  const srcExports = new Map(
    srcChecker.getExportsOfModule(srcMod).map((e) => [e.getName(), dealias(srcChecker, e)]),
  );
  const editsByFile = new Map<string, Map<number, string>>();

  for (const distExp of distChecker.getExportsOfModule(distMod)) {
    const srcSym = srcExports.get(distExp.getName());
    const srcDecl = srcSym?.declarations?.[0];
    const distDecl = dealias(distChecker, distExp).declarations?.[0];
    if (!srcSym || !srcDecl || !distDecl || !insideDist(distDecl.getSourceFile().fileName)) {
      continue;
    }

    const srcFile = srcDecl.getSourceFile().fileName;
    const srcPkg = names.packageOf(srcFile);
    if (srcPkg === "lib" || srcPkg === "?") continue;
    const ns = names.namespaceOf(srcFile);
    const key = `${ns}#${srcSym.getName()}`;
    const isIface = tsMod.isClassDeclaration(distDecl) && knownIfaces.has(key);
    const isData =
      (tsMod.isInterfaceDeclaration(distDecl) || tsMod.isTypeAliasDeclaration(distDecl)) &&
      (knownIfaces.has(key) || knownTypes.has(key) || ns === "penguin" || ns === "penguin.server");
    if ((!isIface && !isData) || dtsKeyStampOf(tsMod, distDecl)?.key === key) continue;

    const sf = distDecl.getSourceFile();
    const pos = distDecl.getStart(sf);
    const fileEdits = editsByFile.get(sf.fileName) ?? new Map<number, string>();
    const prev = fileEdits.get(pos);
    if (prev !== undefined && prev !== key) {
      throw new Error(
        `stamp-plugin-dts: conflicting key '${prev}' vs '${key}' at ${sf.fileName}:${pos}`,
      );
    }
    fileEdits.set(pos, key);
    editsByFile.set(sf.fileName, fileEdits);
  }

  for (const [fileName, fileEdits] of editsByFile) {
    let text = fs.readFileSync(fileName, "utf8");
    for (const [pos, key] of [...fileEdits.entries()].sort((a, b) => b[0] - a[0])) {
      text = `${text.slice(0, pos)}/** @penguin ${key} */\n${text.slice(pos)}`;
    }
    fs.writeFileSync(fileName, text, "utf8");
  }
}

if (process.env.PENGUIN_BUILD_JS_ONLY !== "1") {
  stampPluginDts();
}
