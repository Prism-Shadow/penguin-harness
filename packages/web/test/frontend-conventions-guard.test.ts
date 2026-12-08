/**
 * AST guards for frontend conventions moved out of agent prose (`penguin-harness-frontend`).
 *
 * - Given any app source root (`web`, `library:*`, `plugin:*`), no call wraps `apiErrorText(...)`
 *   inside `toastError(...)` (use `toastApiError(err, ctx)` so reportable failures keep the
 *   problem-report link). Existing legacy hits are ratcheted at exact counts until migrated.
 * - Given any app source file, `S.<prop>` is never read at module scope (`S` is a live binding
 *   swapped on locale change; read it at render or call time).
 * - Given any `<Input>` or `<Select>` JSX element, `className` never carries a `w-*` width utility
 *   (Tailwind emits `.w-full` after smaller widths; size the wrapping box instead).
 * - Given any `<img>` or `<AttachmentImage>` JSX element, `className` never carries
 *   `rounded-control` (Frost's pill radius turns rectangular images into stadiums).
 * - Given `strings.ts` and `strings-en.ts`, every function-valued string uses the same parameter
 *   positions on both sides unless intentionally prefixed with `_`.
 * - Given any app source file, `cursor-pointer` stays within the exact-count legacy allowlist
 *   (`packages/ui/src/cursors.css` owns control cursors).
 * - Given any app JSX file, soft `<Badge size="sm">` stays within the exact-count legacy allowlist
 *   (row/status short labels use `<Pill>`, reserving `<Badge>` for counts or outline/solid weights).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";
import {
  REPO_ROOT,
  appKeyOf,
  expectEveryRootScanned,
  isAppFile,
  scanSources,
  type SourceFile,
} from "./helpers/roots";

const isTestFile = (file: SourceFile): boolean =>
  file.id.includes("/test/") || /\.test\.tsx?$/.test(file.name);

const SCAN = scanSources();
const APP_FILES = SCAN.files.filter((f) => isAppFile(f) && !isTestFile(f));
const JSX_FILES = SCAN.files.filter((f) => f.name.endsWith(".tsx") && !isTestFile(f));

const parsed = new WeakMap<Pick<SourceFile, "id" | "path" | "text">, ts.SourceFile>();

function parse(file: Pick<SourceFile, "id" | "path" | "text">): ts.SourceFile {
  let sf = parsed.get(file);
  if (!sf) {
    sf = ts.createSourceFile(
      file.path,
      file.text,
      ts.ScriptTarget.Latest,
      true,
      file.path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    parsed.set(file, sf);
  }
  return sf;
}

const lineOf = (sf: ts.SourceFile, node: ts.Node): number =>
  sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

function literalChunks(node: ts.Node, out: string[] = []): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.push(node.text);
  else if (ts.isTemplateExpression(node)) {
    out.push(node.head.text);
    for (const span of node.templateSpans) out.push(span.literal.text);
  } else {
    ts.forEachChild(node, (child) => {
      literalChunks(child, out);
    });
  }
  return out;
}

function classNameChunks(attrs: ts.JsxAttributes): string[] {
  const out: string[] = [];
  for (const prop of attrs.properties) {
    if (
      ts.isJsxAttribute(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === "className" &&
      prop.initializer
    ) {
      literalChunks(prop.initializer, out);
    }
  }
  return out;
}

function findToastApiErrorBypass(file: Pick<SourceFile, "id" | "path" | "text">): number[] {
  const sf = parse(file);
  const hits: number[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "toastError" &&
      node.arguments.length > 0
    ) {
      const arg = node.arguments[0];
      if (
        arg !== undefined &&
        ts.isCallExpression(arg) &&
        ts.isIdentifier(arg.expression) &&
        arg.expression.text === "apiErrorText"
      ) {
        hits.push(lineOf(sf, node));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return hits;
}

function findModuleLevelLocaleReads(file: Pick<SourceFile, "id" | "path" | "text">): number[] {
  const sf = parse(file);
  const hits: number[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node) ||
      ts.isTypeNode(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isInterfaceDeclaration(node)
    ) {
      return;
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "S"
    ) {
      hits.push(lineOf(sf, node));
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return hits;
}

const WIDTH_CLASS_RE =
  /(?:^|\s)(?:[a-z0-9-]+:)*w-(?:\d+(?:\.\d+)?|\d+\/\d+|\[[^\]]+\]|px|auto|screen|min|max|fit)(?=\s|$)/;
const ROUNDED_CONTROL_RE = /(?:^|\s)(?:[a-z0-9-]+:)*rounded-control(?=\s|$)/;
const CURSOR_POINTER_RE = /(?:^|\s)(?:[a-z0-9-]+:)*cursor-pointer(?=\s|$)/g;

function findJsxClassViolations(
  file: Pick<SourceFile, "id" | "path" | "text">,
  tags: ReadonlySet<string>,
  pattern: RegExp,
): string[] {
  const sf = parse(file);
  const hits: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      if (tags.has(tag)) {
        for (const chunk of classNameChunks(node.attributes)) {
          const m = chunk.match(pattern);
          if (m) hits.push(`${file.id}:${lineOf(sf, node)} <${tag}> ${m[0].trim()}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return hits;
}

function countCursorPointer(file: Pick<SourceFile, "id" | "path" | "text">): number {
  const sf = parse(file);
  let count = 0;
  function visit(node: ts.Node) {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const matches = node.text.match(CURSOR_POINTER_RE);
      if (matches) count += matches.length;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return count;
}

function collectDictionaryFnParams(
  filePath: string,
  text: string,
): Map<string, readonly { name: string; used: boolean; intentionalUnused: boolean }[]> {
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const result = new Map<
    string,
    readonly { name: string; used: boolean; intentionalUnused: boolean }[]
  >();

  function hasIdentifierRef(root: ts.Node, target: string): boolean {
    let found = false;
    function walk(n: ts.Node) {
      if (found) return;
      if (ts.isIdentifier(n) && n.text === target) {
        const parent = n.parent;
        if (ts.isPropertyAccessExpression(parent) && parent.name === n) return;
        if (ts.isPropertyAssignment(parent) && parent.name === n) return;
        found = true;
        return;
      }
      ts.forEachChild(n, walk);
    }
    walk(root);
    return found;
  }

  function walkObject(obj: ts.ObjectLiteralExpression, prefix: string) {
    for (const prop of obj.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      if (!ts.isIdentifier(prop.name) && !ts.isStringLiteral(prop.name)) continue;
      const key = prefix ? `${prefix}.${prop.name.text}` : prop.name.text;
      if (ts.isObjectLiteralExpression(prop.initializer)) {
        walkObject(prop.initializer, key);
      } else if (
        ts.isArrowFunction(prop.initializer) ||
        ts.isFunctionExpression(prop.initializer)
      ) {
        const fn = prop.initializer;
        result.set(
          key,
          fn.parameters.map((p) => {
            const name = ts.isIdentifier(p.name) ? p.name.text : p.name.getText(sf);
            return {
              name,
              used: hasIdentifierRef(fn.body, name),
              intentionalUnused: name.startsWith("_"),
            };
          }),
        );
      }
    }
  }

  sf.forEachChild((stmt) => {
    if (!ts.isVariableStatement(stmt)) return;
    for (const decl of stmt.declarationList.declarations) {
      if (!decl.initializer) continue;
      const expr = ts.isAsExpression(decl.initializer)
        ? decl.initializer.expression
        : decl.initializer;
      if (ts.isObjectLiteralExpression(expr)) walkObject(expr, "");
    }
  });

  return result;
}

function diffStringFnParams(zhText: string, enText: string): string[] {
  const zh = collectDictionaryFnParams("strings.ts", zhText);
  const en = collectDictionaryFnParams("strings-en.ts", enText);
  const mismatches: string[] = [];
  for (const [key, zp] of zh) {
    const ep = en.get(key);
    if (!ep) continue;
    const maxLen = Math.max(zp.length, ep.length);
    for (let i = 0; i < maxLen; i++) {
      const z = zp[i];
      const e = ep[i];
      const zu = z?.used ?? false;
      const eu = e?.used ?? false;
      if (zu === eu) continue;
      if (!zu && z?.intentionalUnused) continue;
      if (!eu && e?.intentionalUnused) continue;
      mismatches.push(
        `${key}[${i}]: zh(${z?.name ?? "<omitted>"}=${zu}) vs en(${e?.name ?? "<omitted>"}=${eu}) — interpolate or prefix unused parameter with "_"`,
      );
    }
  }
  return mismatches;
}

/** Exact counts of legacy `toastError(apiErrorText(...))` calls; new ones fail, fixed ones shrink. */
const LEGACY_TOAST_API_ERROR: Readonly<Record<string, number>> = {
  "state/use-tool-bindings.ts": 1,
  "library/model/src/web/models/default-models.tsx": 2,
  "library/project/src/web/projects/project-dialogs/dictation-polish-settings.tsx": 2,
  "library/session/src/web/chat/voice/voice-scope.tsx": 1,
};

/** Exact counts of legacy `w-*` utilities directly on `<Input>` / `<Select>` `className`. */
const LEGACY_CONTROL_WIDTH: Readonly<Record<string, number>> = {
  "library/messaging/src/web/wechat-scan-connect.tsx": 1,
  "library/setting/src/web/archived-sessions-section.tsx": 2,
  "plugins/storage/src/web/storage-sessions-dialog.tsx": 3,
};

function countSoftSmallBadges(file: Pick<SourceFile, "id" | "path" | "text">): number {
  const sf = parse(file);
  let count = 0;
  function visit(node: ts.Node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(sf) === "Badge"
    ) {
      let hasSm = false;
      let hasNonSoftVariant = false;
      for (const prop of node.attributes.properties) {
        if (!ts.isJsxAttribute(prop) || !ts.isIdentifier(prop.name)) continue;
        const val =
          prop.initializer && ts.isStringLiteral(prop.initializer) ? prop.initializer.text : "";
        if (prop.name.text === "size" && val === "sm") hasSm = true;
        if (prop.name.text === "variant" && val !== "" && val !== "soft") hasNonSoftVariant = true;
      }
      if (hasSm && !hasNonSoftVariant) count++;
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return count;
}

/** Exact counts of legacy soft `<Badge size="sm">` in app files; use `<Pill>` for new status/row labels. */
const LEGACY_SOFT_SMALL_BADGE: Readonly<Record<string, number>> = {
  "library/organization/src/web/company/org-switcher.tsx": 1,
  "library/project/src/web/projects/project-dialogs/command-policy-table.tsx": 1,
  "library/session/src/web/dock/session-workbench-page.tsx": 1,
};

/** Exact counts of legacy `cursor-pointer` strings in app files; new ones fail, removed ones shrink. */
const LEGACY_CURSOR_POINTER: Readonly<Record<string, number>> = {
  "library/agent/src/web/agents/agents-page.tsx": 1,
  "library/agent/src/web/agents/workbench-row.tsx": 1,
  "library/plugin/src/web/plugin-batch-install.tsx": 5,
  "library/plugin/src/web/plugin-card.tsx": 1,
  "library/plugin/src/web/plugin-install-flow.tsx": 1,
  "library/session/src/web/chat/toolbar/main-session-details.tsx": 1,
  "library/session/src/web/dock/session-workbench-page.tsx": 1,
  "library/trace/src/web/traces/timeline-chart.tsx": 5,
  "plugins/task-manager/src/web/task-manager-page.tsx": 5,
};

function compareCounts(
  actual: Readonly<Record<string, number>>,
  expected: Readonly<Record<string, number>>,
  label: string,
): string[] {
  const problems: string[] = [];
  for (const key of new Set([...Object.keys(actual), ...Object.keys(expected)]).values()) {
    const got = actual[key] ?? 0;
    const want = expected[key] ?? 0;
    if (got > want)
      problems.push(`${key}: ${got} ${label} hit(s), expected ${want} (new violation)`);
    else if (got < want)
      problems.push(`${key}: ${got} ${label} hit(s), expected ${want} (shrink allowlist entry)`);
  }
  return problems.sort();
}

describe("frontend convention AST guards", () => {
  it("detects violations and ignores safe shapes on synthetic fixtures", () => {
    const f = (path: string, text: string) => ({ id: path, path, text });
    expect(
      findToastApiErrorBypass(
        f("a.ts", "toastError(apiErrorText(err)); toastApiError(err); toastError('local');"),
      ),
    ).toEqual([1]);
    expect(
      findModuleLevelLocaleReads(
        f(
          "b.ts",
          "const BAD = S.common.save;\nconst OK = () => S.common.save;\n// S.common.save\n",
        ),
      ),
    ).toEqual([1]);
    expect(
      findJsxClassViolations(
        f(
          "c.tsx",
          'export const X = () => <><Input className="w-48 min-w-0" /><Input className="min-w-0 flex-1" /><div className="w-48"><Select /></div></>;',
        ),
        new Set(["Input", "Select"]),
        WIDTH_CLASS_RE,
      ),
    ).toEqual(["c.tsx:1 <Input> w-48"]);
    expect(
      findJsxClassViolations(
        f(
          "d.tsx",
          'export const X = () => <><img className="rounded-control" /><AttachmentImage className="rounded-md" /></>;',
        ),
        new Set(["img", "AttachmentImage"]),
        ROUNDED_CONTROL_RE,
      ),
    ).toEqual(["d.tsx:1 <img> rounded-control"]);
    expect(
      diffStringFnParams(
        "export const zh = { a: (n: number) => `${n} 项`, b: (_n: number) => '项' };",
        "export const en = { a: (n: number) => 'items', b: (n: number) => `${n} items` };",
      ).length,
    ).toBe(1);
    expect(
      countSoftSmallBadges(
        f(
          "e.tsx",
          'export const X = () => <><Badge size="sm" tone="neutral">Idle</Badge><Badge size="sm" variant="outline">3</Badge><Pill tone="muted">Idle</Pill></>;',
        ),
      ),
    ).toBe(1);
  });

  it("scans every source root", () => {
    expectEveryRootScanned(SCAN);
  });

  it("forbids new toastError(apiErrorText(...)) calls (use toastApiError instead)", () => {
    const counts: Record<string, number> = {};
    for (const file of APP_FILES) {
      const hits = findToastApiErrorBypass(file);
      if (hits.length > 0) counts[appKeyOf(file.id)] = hits.length;
    }
    expect(compareCounts(counts, LEGACY_TOAST_API_ERROR, "toastError(apiErrorText)")).toEqual([]);
  });

  it("forbids hoisting S.* locale reads to module scope", () => {
    const hits: string[] = [];
    for (const file of APP_FILES) {
      for (const line of findModuleLevelLocaleReads(file)) hits.push(`${file.id}:${line}`);
    }
    expect(hits).toEqual([]);
  });

  it("forbids passing new w-* directly to <Input> or <Select> className", () => {
    const tags = new Set(["Input", "Select"]);
    const counts: Record<string, number> = {};
    for (const file of JSX_FILES) {
      const hits = findJsxClassViolations(file, tags, WIDTH_CLASS_RE);
      if (hits.length > 0) counts[appKeyOf(file.id)] = hits.length;
    }
    expect(compareCounts(counts, LEGACY_CONTROL_WIDTH, "<Input|Select> w-*")).toEqual([]);
  });

  it("forbids rounded-control on <img> or <AttachmentImage>", () => {
    const tags = new Set(["img", "AttachmentImage"]);
    const hits = JSX_FILES.flatMap((file) =>
      findJsxClassViolations(file, tags, ROUNDED_CONTROL_RE),
    );
    expect(hits).toEqual([]);
  });

  it("checks bilingual function-valued string parameters match unless prefixed with _", () => {
    const zh = readFileSync(join(REPO_ROOT, "packages/web/src/lib/strings.ts"), "utf8");
    const en = readFileSync(join(REPO_ROOT, "packages/web/src/lib/strings-en.ts"), "utf8");
    expect(diffStringFnParams(zh, en)).toEqual([]);
  });

  it("ratchets cursor-pointer across app files (cursors.css owns control cursors)", () => {
    const counts: Record<string, number> = {};
    for (const file of APP_FILES) {
      const n = countCursorPointer(file);
      if (n > 0) counts[appKeyOf(file.id)] = n;
    }
    expect(compareCounts(counts, LEGACY_CURSOR_POINTER, "cursor-pointer")).toEqual([]);
  });

  it("ratchets soft <Badge size='sm'> across app files (use <Pill> for short status/row labels)", () => {
    const counts: Record<string, number> = {};
    for (const file of JSX_FILES.filter(isAppFile)) {
      const n = countSoftSmallBadges(file);
      if (n > 0) counts[appKeyOf(file.id)] = n;
    }
    expect(compareCounts(counts, LEGACY_SOFT_SMALL_BADGE, 'soft <Badge size="sm">')).toEqual([]);
  });
});
