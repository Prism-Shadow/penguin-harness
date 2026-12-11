/**
 * Guard: no entry in either dictionary (lib/strings.ts, lib/strings-en.ts) is a wall of text.
 *
 * - An entry longer than {@link CAP} fails, naming its key, its file and line, and its length.
 *   The two languages share one cap: a CJK character counts as {@link CJK_WEIGHT} characters,
 *   about the ratio between an English entry and its Chinese counterpart in these dictionaries,
 *   so the same paragraph lands on the same side of the line in both.
 * - A prompt the app hands to an agent (the composer's prefilled tasks, the AI-create and import
 *   instructions) is not read by a person on the page, and is exempt by its key's name.
 * - An entry on {@link PRECISE} is long because the behaviour it explains is precise: a
 *   destructive action, a permission, a data location, a platform's delivery rules. Every entry
 *   on the list is still over the cap in at least one language, so the list cannot rot.
 *
 * The cap is the line past which text is a wall even behind a "?" or a fold. Help text that
 * stays on the page aims for one sentence (about 160 characters); that judgement is the review
 * checklist's, not this test's.
 *
 * The dictionaries are parsed, not imported: a function-valued entry is read as its template,
 * with each interpolation counted as three characters, so an entry that takes arguments is held
 * to the same cap without inventing arguments for it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./helpers/roots";

const DICTIONARIES = ["packages/web/src/lib/strings.ts", "packages/web/src/lib/strings-en.ts"];

/** The most an entry may weigh, in English characters. */
const CAP = 300;

/** What one CJK character (or full-width punctuation mark) weighs against an English one. */
const CJK_WEIGHT = 2.5;

const CJK = /[　-〿㐀-鿿豈-﫿＀-￯]/u;

/** Keys whose text is a prompt sent to an agent, not copy a person reads on the page. */
const AGENT_PROMPT = /^(prompt|promptFor|mission)$|Prompt$|PromptTail$|Tail$/;

/**
 * Entries allowed past the cap, by key, each because the behaviour it explains is precise. A new
 * entry needs a reason of the same kind; "it is behind a ?" is not one.
 */
const PRECISE: ReadonlySet<string> = new Set([
  // A destructive action's confirmation: what is lost, what is kept, and the safer alternative.
  "company.deleteOrgConfirm",
  // The @-chain's hop rules and their limit.
  "company.channels.hopInfo",
  // Where memory and vault data live, who can read them, and when a change takes effect.
  "memory.desc",
  "memory.keptFilesHint",
  "vault.desc",
  // What each messaging platform renders, and why a message did not arrive.
  "messaging.renderMarkdownHelpFeishu",
  "messaging.renderMarkdownHelpQQ",
  "messaging.renderMarkdownHelpTelegram",
  "messaging.renderMarkdownHelpWeChat",
  "messaging.troubleGroupPrivacy",
  "messaging.troubleNoGroupInbound",
  "messaging.troubleOnePoller",
  "messaging.troubleWeChatReplyWindow",
  "messaging.machineHelp",
  // How a command is matched against the policy, and what it does not cover.
  "project.commandPolicyInfo",
  // Server-wide switches an admin sets: what turning them off stops, and what it leaves alone.
  "settings.companyModeServerInfo",
  "settings.moduleRequests.info",
  // A system permission that is asked for only once.
  "settings.notificationsInfo",
  // The desktop app's tray: what closing the window does on each platform.
  "settings.trayIconInfo",
]);

interface Entry {
  key: string;
  file: string;
  line: number;
  weight: number;
}

/** The text of a string-valued expression, with each interpolation as "{x}". */
function textOf(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce((s, span) => `${s}{x}${span.literal.text}`, node.head.text);
  }
  if (ts.isTaggedTemplateExpression(node)) return textOf(node.template);
  if (ts.isParenthesizedExpression(node)) return textOf(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = textOf(node.left);
    const right = textOf(node.right);
    if (left !== undefined || right !== undefined) return `${left ?? "{x}"}${right ?? "{x}"}`;
  }
  return undefined;
}

function weigh(text: string): number {
  let weight = 0;
  for (const ch of text) weight += CJK.test(ch) ? CJK_WEIGHT : 1;
  return weight;
}

function propertyName(name: ts.PropertyName): string {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)
    ? name.text
    : "?";
}

/**
 * Every string an entry can show, keyed by its path under the dictionary object. A function's
 * branches (`n === 1 ? "…" : "…"`) are separate strings under the same key.
 */
function entriesOf(file: string, source: string): Entry[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: Entry[] = [];
  const visit = (node: ts.Node, path: readonly string[]): void => {
    let here = path;
    if (ts.isPropertyAssignment(node)) here = [...path, propertyName(node.name)];
    const text = ts.isExpression(node) ? textOf(node) : undefined;
    if (text !== undefined && here.length > 0) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      found.push({ key: here.join("."), file, line, weight: weigh(text) });
      return;
    }
    ts.forEachChild(node, (child) => visit(child, here));
  };
  visit(sf, []);
  return found;
}

function isAgentPrompt(key: string): boolean {
  return AGENT_PROMPT.test(key.slice(key.lastIndexOf(".") + 1));
}

const ENTRIES = DICTIONARIES.flatMap((file) =>
  entriesOf(file, readFileSync(join(REPO_ROOT, file), "utf8")),
);

const overCap = (entries: readonly Entry[]): Entry[] =>
  entries.filter((e) => e.weight > CAP && !isAgentPrompt(e.key));

describe("dictionary entry length", () => {
  it("reads both dictionaries", () => {
    for (const file of DICTIONARIES) {
      expect(ENTRIES.filter((e) => e.file === file).length, file).toBeGreaterThan(1000);
    }
  });

  it("keeps every entry under the cap, unless the behaviour it explains is precise", () => {
    const walls = overCap(ENTRIES)
      .filter((e) => !PRECISE.has(e.key))
      .map((e) => `${e.key} (${e.file}:${e.line}): ${Math.round(e.weight)} > ${CAP}`);
    expect(
      walls,
      "Say it in one sentence, move the rest behind a disclosure or into a docs page, and " +
        "change both dictionaries together. Only precise behaviour (a destructive action, a " +
        "permission, a data location, a platform rule) goes on PRECISE, with its reason.",
    ).toEqual([]);
  });

  it("keeps the precise list real (guards it against rot)", () => {
    const over = new Set(overCap(ENTRIES).map((e) => e.key));
    for (const key of PRECISE) expect(over, `${key} is no longer over the cap`).toContain(key);
  });

  it("weighs a CJK character as more than one, and an interpolation as a short word", () => {
    // Without this the cap could silently stop seeing one language and still report clean.
    const [zh] = entriesOf("probe.ts", 'const zh = { a: "中文" };');
    const [en] = entriesOf("probe.ts", "const en = { a: `ab${n}` };");
    expect(zh).toMatchObject({ key: "a", weight: 2 * CJK_WEIGHT });
    expect(en).toMatchObject({ key: "a", weight: 5 });
    expect(
      entriesOf("probe.ts", 'const en = { b: { c: (n: number) => (n ? "x" : "yy") } };'),
    ).toMatchObject([
      { key: "b.c", weight: 1 },
      { key: "b.c", weight: 2 },
    ]);
  });
});
