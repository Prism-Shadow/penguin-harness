// What a run may say of a result. An author praises his own work, and a reader takes every sentence
// of it for a fact: "handles corrections", "verified", "the Workspace is untouched". So the user
// gets no sentence that a judge found wrong, none about folders he never sees, and of a program
// nothing about how it behaves: what the tests cover the script says itself, in numbers.
import path from "node:path";
import { listFiles, readText } from "./files.mjs";
import { wordsOnly } from "./trials.mjs";

const FOLDER =
  /\b(workspace|scratchpad|(sub)?folders?|director(y|ies))\b|工作区|工作目录|目录|文件夹/i;
const AS_BEFORE =
  /\b(un(touched|changed|modified|altered)|intact|(not|nothing|never|no)\b.*\b(touch|chang|modif|alter)|(didn|wasn|hasn)['’]t\b.*\b(touch|chang|modif|alter)|as (it|they) (is|are|was|were))|未.{0,4}(改|动|变|碰)|没有?.{0,6}(改|动过|变)|保持(不变|原样)|原封不动/i;
const untouched = (text) => FOLDER.test(text) && AS_BEFORE.test(text);

/** The sentences of a line, each with what separates it from the next. */
export const sentencesOf = (line) => line.match(/.+?(?:[。！？；]+|[.!?]+(?=\s|$)|$)\s*/gu) ?? [];
/** The parts of a sentence between its commas. */
const clausesOf = (sentence) => sentence.match(/.+?(?:，|[,;](?=\s)|$)\s*/gu) ?? [];

/** A line without what `out` says of its sentences; null when nothing is left of it. */
function trimmed(line, cut) {
  const kept = sentencesOf(line).map(cut).join("").trimEnd();
  if (kept === line.trimEnd()) return line;
  return /[\p{L}\p{N}]/u.test(kept.replace(/^\s*([-*+]|\d+[.)])\s/, ""))
    ? kept.replace(/；$/, "。")
    : null;
}

/** Applies `edit(line, i, lines)` outside code; a line it gives null for goes, with the gap it leaves. */
function eachLine(text, edit) {
  let code = false;
  const lines = text.split("\n");
  return lines
    .flatMap((line, i) => {
      const fence = /^\s*(```|~~~)/.test(line);
      if (fence) code = !code;
      const now = fence || code ? line : edit(line, i, lines);
      return now === null ? [] : [now];
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

/**
 * An answer without remarks that some folder was left as it was: they are about where the run had it
 * put its files. Where the task itself speaks of folders they may matter, and nothing is taken out.
 */
export function withoutFolders(text, task) {
  if (FOLDER.test(task)) return text;
  const cut = (sentence) => {
    if (!untouched(sentence)) return sentence;
    const open = sentence.replace(/\s*[(（][^()（）]*[)）]/g, (part) =>
      untouched(part) ? "" : part,
    );
    if (!untouched(open)) return open;
    const kept = clausesOf(open).filter((clause) => !untouched(clause));
    // The remark can be the first clause of two that only make sense together.
    if (kept.length === 0 || untouched(kept.join(""))) return "";
    const end = /[。！？；.!?;]?\s*$/u.exec(open)[0];
    return `${kept.join("").replace(/[，,；;。.\s]+$/u, "")}${end}`;
  };
  return eachLine(text, (line) => trimmed(line, cut));
}

const BEHAVES =
  /\b(supports?|supporting|handles?|handling|remember(s|ing)?|recogni[sz](es?|ing)|understands?|copes?|verif(y|ied)|validated|tested|covers?|covered|covering|correctly|reliabl[ey]|robust(ly)?|accurate(ly)?|asks? (back|again|for)|(requests?|prompts?) for|each (reply|answer|output)|repl(y|ies) (once|with))\b|支持|能够|记住|(能|可|会)以?(识别|处理|理解|追问|指出|保留|自动)|(已|经)?(验证|实测|测试|覆盖)|正确|准确|追问|通过|每(输入|读)一行|(回复|输出)[^。]{0,6}(列出|给出)/i;
/** What it does not do is what its user has to know, so that stays. */
const LIMIT =
  /\b(not|cannot|unsupported|limit(s|ed|ations?)?)\b|n['’]t\b|不(支持|处理|识别|理解|能|会|认|接受)|无法|未(支持|处理|解析|识别|实现)|限制|暂不/i;
const HEADING = /^\s*(#+\s|\*\*|[-*+]\s)?.{0,60}?[:：]\s*(\*\*)?\s*$/;
const LIST = /^\s*([-*+]|\d+[.)])\s/;
const claims = (text) => BEHAVES.test(text) && !LIMIT.test(text);

/** The sentences of a program's answer that say how it behaves; what is listed below one goes with it. */
export function behaviour(text) {
  const found = [];
  withoutBehaviour(text, (sentence) => found.push(sentence.trim()));
  return found;
}
function withoutBehaviour(text, dropped = () => {}) {
  let list = false;
  return eachLine(text, (line) => {
    if (list && line.trim() === "") return line;
    if (list && LIST.test(line)) {
      if (LIMIT.test(line)) return line;
      dropped(line);
      return null;
    }
    list = HEADING.test(line) && claims(line);
    return trimmed(line, (sentence) => {
      if (!claims(sentence)) return sentence;
      dropped(sentence);
      return "";
    });
  });
}

/** Whether a sentence is, or stands in, one of the `passages` a judge named by their first words. */
export function doubted(sentence, passages) {
  const said = wordsOnly(sentence);
  return (
    said.length > 0 &&
    passages.some(({ part }) => {
      const named = wordsOnly(part);
      return (
        named.length > 0 && (said.includes(named) || (said.length > 5 && named.includes(said)))
      );
    })
  );
}

/**
 * What the user gets of the answer that came with a program: where it is, how to start it and what
 * it does not do. `wrong` are the passages a judge found wrong.
 */
export const programAnswer = (text, wrong) =>
  eachLine(withoutBehaviour(text), (line) =>
    trimmed(line, (sentence) => (doubted(sentence, wrong) ? "" : sentence)),
  ).trim();

/** Whatever of a result somebody reads: its answer, and the texts beside it. */
export const wordsIn = (dir) =>
  [
    path.join(dir, "answer.md"),
    ...listFiles(path.join(dir, "files"))
      .filter((file) => /\.(md|txt|html?|csv|tex)$/i.test(file))
      .map((file) => path.join(dir, "files", file)),
  ]
    .map((file) => readText(file) ?? "")
    .join("\n");

/** The sentences of a text that some words of it are from, or null when they do not stand in it. */
export function sentencesWith(text, words) {
  const said = wordsOnly(words);
  if (said.length === 0 || !wordsOnly(text).includes(said)) return null;
  const of = (sentence) => {
    const all = wordsOnly(sentence);
    return all.length > 0 && (all.includes(said) || said.includes(all));
  };
  return text.split("\n").flatMap(sentencesOf).filter(of);
}
