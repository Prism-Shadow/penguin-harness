#!/usr/bin/env node
// The background agent's tool: `look <folder> <command>`, called through the launcher in its
// folder (launcher.mjs). Everything that leaves the machine, reaches the user or stays in the
// Memory goes through here, so that the rules are checked and not only asked for. How long and how
// much it may look is the harness's to limit (stop.mjs), not this command's.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { everyRounds, setEveryRounds } from "./changes.mjs";
import { dropHabit, habitsOf, keepHabit, memoryOff } from "./habits.mjs";
import { readJson, readText, writeJson, writeText } from "./files.mjs";
import { refusal } from "./private.mjs";
import { releases } from "./releases.mjs";
import { PAGE_CHARS, asMaterial, passages, read, search } from "./web.mjs";

const HEADLINE_CHARS = 120;
const NOTE_CHARS = 2000;
/** Where the background agent writes its note. */
const OUT = "out";

const [dir, command, ...rest] = process.argv.slice(2);
const look = readJson(path.join(dir, "look.json"));
const messages = readJson(path.join(dir, "messages.json"));
const said = messages.filter((m) => m.role === "user");
const today = new Date().toISOString().slice(0, 10);
const { values, positionals } = parseArgs({
  args: rest,
  allowPositionals: true,
  options: {
    from: { type: "string" },
    headline: { type: "string" },
    note: { type: "string" },
    find: { type: "string" },
  },
});
const text = positionals.join(" ").trim();
// The addresses this look has come across. The agent may call this several times at once, so the
// file is only ever added to.
const SEEN = path.join(dir, "seen.txt");
const known = () => new Set((readText(SEEN) ?? "").split("\n"));
const bare = (url) => url.replace(/#.*$/, "").replace(/\/$/, "");
const remember = (urls) =>
  fs.appendFileSync(SEEN, `${[...new Set(urls.map(bare))].slice(0, 1000).join("\n")}\n`);

/** A path the agent gave, in the folder it writes to and nowhere else. */
function written(name) {
  const file = path.resolve(dir, OUT, name);
  if (!file.startsWith(path.join(dir, OUT) + path.sep)) throw new Error(`write it into ${OUT}/`);
  return file;
}

const COMMANDS = {
  async search() {
    if (!text) throw new Error("say what to search for");
    const why = refusal(
      text,
      look.private,
      said.map((m) => m.text),
    );
    if (why) throw new Error(`not sent: ${why}. Search for the subject in general words.`);
    const found = await search(text);
    remember(found.urls);
    return asMaterial("search results", found.text);
  },

  async release() {
    if (!/^@?[\w.-]+(\/[\w.-]+)?$/.test(text))
      throw new Error("give the name of one package or product");
    const why = refusal(text, look.private, []);
    if (why) throw new Error(`not sent: ${why}`);
    const from = values.from?.replace(/^v/, "");
    if (from && !/^\d+(\.\d+){0,3}$/.test(from)) throw new Error("--from is a version such as 4.2");
    const found = await releases(text, from);
    remember(found.urls);
    return asMaterial("versions", found.text);
  },

  async read() {
    const url = URL.parse(text);
    if (!url) throw new Error("give one web address");
    // An address a search or a page gave may be anything. One the agent wrote itself could carry
    // something out in its path, so it has to look like the address of a page.
    if (!known().has(bare(url.href))) {
      const parts = decodeURIComponent(url.pathname).split("/");
      const why =
        url.search || url.pathname.length > 150 || parts.some((part) => part.length > 60)
          ? "it is not an address a search or a page gave"
          : refusal(parts.join(" ").slice(0, 160), look.private, []);
      if (why) throw new Error(`not fetched: ${why}`);
    }
    const page = await read(url.href);
    remember([url.href, page.url, ...page.urls]);
    const file = path.join(dir, "pages", `${process.pid}.txt`);
    writeText(file, page.text);
    if (values.find) {
      const found = passages(page.text, values.find).slice(0, PAGE_CHARS);
      const all = `[the whole page: ${file}]`;
      return asMaterial(
        page.url,
        `${found || `Nothing on this page has “${values.find}”.`}\n${all}`,
      );
    }
    const shown = page.text.slice(0, PAGE_CHARS);
    const more =
      shown.length < page.text.length
        ? `\n[cut here; all ${page.text.length} characters: ${file}]`
        : "";
    return asMaterial(page.url, `${shown}${more}`);
  },

  habits() {
    const kept = habitsOf(look.agentState).map((line, i) => `${i + 1}. ${line.slice(2)}`);
    const once = (readJson(path.join(dir, "..", "seen-once.json")) ?? []).map(
      (h) => `- ${h.text} (${h.from.join(", ")})`,
    );
    return `Kept in the Memory:\n${kept.join("\n") || "none yet"}\n\nSeen once in this conversation, not kept:\n${once.join("\n") || "none"}`;
  },

  habit() {
    if (memoryOff(look.agentState)) return "This Agent keeps no Memory: leave habits out.";
    const ids = (values.from ?? "").split(/[\s,]+/).filter(Boolean);
    const from = said.filter((m) => ids.includes(m.id));
    const became = keepHabit({
      agentState: look.agentState,
      text,
      from,
      session: look.session,
      today,
    });
    if (became === "kept") return "Kept.";
    const file = path.join(dir, "..", "seen-once.json");
    writeJson(file, [...(readJson(file) ?? []), { text, from: from.map((m) => m.id) }].slice(-20));
    return "Not kept: one message is not a habit. It is listed as seen once; name both messages when you see it again.";
  },

  "drop-habit": () => `Dropped: ${dropHabit(look.agentState, Number(text), today)}`,

  every() {
    if (!/^\d{1,3}$/.test(text)) return `Now: ${everyRounds(look.agentState)}`;
    setEveryRounds(look.agentState, Number(text));
    return `From now on after every ${text} messages of the user (0 = only after a compaction).`;
  },

  done() {
    const headline = (values.headline ?? "").replace(/\s+/g, " ").trim();
    const note = values.note ? (readText(written(values.note)) ?? "").trim() : "";
    if (values.note && !note) throw new Error(`there is nothing in ${values.note}`);
    if (note && !headline)
      throw new Error("a note needs a --headline: the one line the user reads");
    if (headline.length > HEADLINE_CHARS) {
      throw new Error(
        `the headline has ${headline.length} characters, ${HEADLINE_CHARS} are the most`,
      );
    }
    if (note.length > NOTE_CHARS) {
      throw new Error(`the note has ${note.length} characters, ${NOTE_CHARS} are the most`);
    }
    const cited = [...note.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)].map((m) =>
      bare(m[0].replace(/[.,;:]+$/, "")),
    );
    const unseen = cited.filter((url) => !known().has(url));
    if (unseen.length > 0) throw new Error(`you have not seen ${unseen[0]}: cite pages you read`);
    if (note && cited.length === 0)
      throw new Error("the note names no source: give the address behind each finding");
    writeJson(path.join(dir, "result.json"), {
      at: new Date().toISOString(),
      headline,
      ...(note ? { note } : {}),
    });
    return "Done. Stop here.";
  },
};

try {
  if (!Object.hasOwn(COMMANDS, command ?? "")) {
    throw new Error(`unknown command; there are ${Object.keys(COMMANDS).join(", ")}`);
  }
  process.stdout.write(`${await COMMANDS[command]()}\n`);
} catch (err) {
  const readOnly = ["EROFS", "EACCES", "EPERM"].includes(err.code);
  process.stderr.write(
    `${readOnly ? "The Agent State is read-only in this conversation: leave habits out." : err.message}\n`,
  );
  process.exitCode = 1;
}
