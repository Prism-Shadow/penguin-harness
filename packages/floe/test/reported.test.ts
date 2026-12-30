/**
 * Which evolution cards of a conversation are shown: only what the mode itself handed over in the
 * same turn, in its own words, whatever surface shows it.
 */
import { describe, expect, it } from "vitest";
import {
  createFloeParser,
  FallbackStream,
  reportedIn,
  toFallback,
  TurnReader,
  type FloeElement,
  type TurnInput,
} from "../src/index.js";

/** A card as the mode writes it; the figures are test data. */
const card = (to: number, lesson = "Read the fee table first") => `<Evolution
  phase="done"
  outcome="improved"
  agent={{"from":4,"to":5}}
  versions={["First version","Second version"]}
  scores={[{"name":"Total","values":[60,${to}],"max":100,"total":true}]}
  better={[{"what":"Late cancellations","before":"free","after":"half the price"}]}
  lesson={{"kind":"skill","name":"fees","summary":"${lesson}"}}
/>`;

const harness = (text: string): TurnInput => ({ kind: "harness", text });
const news = (text: string) =>
  harness(`Self-evolution: there is news for the user. It stands below; send it on.\n\n${text}`);
const ran = (cmd: string, output: string): TurnInput => ({
  kind: "tool",
  name: "exec_command",
  arguments: JSON.stringify({ cmd }),
  output,
});
const LAUNCHER = "/data/agents/helper/scratchpad/session-1/evolve/evolve";

const shown = (reply: string, ...turn: TurnInput[]) =>
  toFallback(reply, { lang: "en", reported: reportedIn(turn) });

describe("an evolution card in a reply", () => {
  it("is shown when the mode's message of the same turn has it", () => {
    const reply = `Here it is.\n\n${card(90)}\n\nThe files are in place.`;
    for (const opening of ["Self-evolution: news.", "RSI Loop: the run is over."]) {
      const text = shown(reply, harness(`${opening}\n\nHere it is.\n\n${card(90)}`));
      expect(text).toContain("90");
      expect(text).toMatch(/^Here it is\.[^]*The files are in place\.$/);
    }
  });

  it("is shown when the mode's own take command printed it, however the call is written", () => {
    for (const command of [
      `${LAUNCHER} take`,
      `"/Users/An Li/x/scratchpad/session-1/evolve/evolve" take`,
      `& "C:/Users/An Li/x/scratchpad/session-1/evolve/evolve.cmd" take`,
      `cd "/work/my files" && ${LAUNCHER} take 2>&1`,
    ])
      expect(shown(card(90), ran(command, `It went well.\n\n${card(90)}\n`)), command).toContain(
        "90",
      );
  });

  it("leaves nothing but the text around it when the run reported none", () => {
    const invented = '<Evolution phase="done" outcome="improved" />';
    for (const reply of [invented, card(100)])
      expect(shown(`Done.\n\n${reply}\n\nAsk me anything.`, news("Nothing new."))).toBe(
        "Done.\n\nAsk me anything.",
      );
    expect(shown(card(100))).toBe("");
  });

  it("is left out when anything of it is not what the run reported", () => {
    const turn = news(card(90));
    expect(shown(card(100), turn)).toBe("");
    expect(shown(card(90, "Read the whole table"), turn)).toBe("");
    expect(shown(card(90).replace(/ {2}agent=.*\n/, ""), turn)).toBe("");
    expect(shown(card(90).replace("/>", '  task="A harder one"\n/>'), turn)).toBe("");
  });

  it("may be laid out differently, and a reworded sentence shows as the mode wrote it", () => {
    const turn = news(card(90));
    const flat = card(90).replace(/\n */g, " ").replaceAll('":', '": ');
    expect(shown(flat, turn)).toBe(shown(card(90), turn));
    const reworded = card(90).replace("half the price", "the full price of 80");
    expect(shown(reworded, turn)).toContain("half the price");
    expect(shown(reworded, turn)).not.toContain("80");
  });

  it("is not proven by what any other command prints", () => {
    const beside = [
      `cat report.md`,
      `echo ${LAUNCHER} take`,
      `${LAUNCHER} status`,
      `${LAUNCHER} take; cat report.md`,
      `cat report.md && ${LAUNCHER} take`,
      `${LAUNCHER} take | cat - report.md`,
      `cd $(cat report.md >&2) && ${LAUNCHER} take`,
      `$(cat report.md) ${LAUNCHER} take`,
      `./evolve take`,
    ];
    for (const command of beside) expect(shown(card(90), ran(command, card(90))), command).toBe("");
    const read: TurnInput = {
      ...(ran(`${LAUNCHER} take`, card(90)) as object),
      name: "read_file",
    } as TurnInput;
    expect(shown(card(90), read)).toBe("");
  });

  it("is not proven by other messages of the harness, which can quote the Agent", () => {
    const notice = `[background_task_done]\nA command has finished.\n\n${card(90)}\n[/background_task_done]`;
    expect(shown(card(90), harness(notice))).toBe("");
  });

  it("is left out inside another block too, and every other block stays", () => {
    const reply = `<Card title="Result">\n${card(100)}\n<Stat label="Bookings" value={42} />\n</Card>`;
    expect(shown(reply)).toBe("**Result**\n\n- **Bookings**: 42");
  });
});

describe("a card while the reply is being written", () => {
  /** What is known of the card at every length of the reply: its attributes, or that it is due. */
  const steps = (reply: string, turn: TurnInput[]) => {
    const reported = reportedIn(turn);
    const parser = createFloeParser();
    return Array.from({ length: reply.length }, (_, i) => {
      const [node] = reported.keep(parser.update(reply.slice(0, i + 1)).nodes) as FloeElement[];
      if (node === undefined) return "nothing";
      return node.tagDone ? "card" : "due";
    });
  };

  it("has its place from the first character on when the run reported it", () => {
    const seen = steps(card(90), [news(card(90))]);
    expect(seen.slice("<Evolution ".length, -1).every((step) => step === "due")).toBe(true);
    expect(seen.at(-1)).toBe("card");
  });

  it("never appears when the run reported none, and goes as soon as it differs", () => {
    expect(new Set(steps(card(100), [news("Nothing new.")]))).toEqual(new Set(["nothing"]));
    const seen = steps(card(100), [news(card(90))]);
    expect(seen).not.toContain("card");
    expect(seen.at(-1)).toBe("nothing");
  });

  it("waits for the rest of what the mode printed instead of being ruled out", () => {
    let asked = 0;
    const part = { ...ran(`${LAUNCHER} take`, "It went"), rest: () => asked++ } as TurnInput;
    const reported = reportedIn([part]);
    const reply = createFloeParser();
    reply.update(card(90));
    const [node] = reported.keep(reply.finish().nodes) as FloeElement[];
    expect(node).toMatchObject({ tagDone: false, attrs: {} });
    expect(shown(card(90), part)).toBe("");
    reported.rest?.();
    expect(asked).toBe(1);
  });
});

describe("a conversation read record by record", () => {
  const user = (text: string, sender?: string) => ({
    type: "model_msg",
    payload: { type: "text", role: "user", text, ...(sender ? { sender } : {}) },
  });
  const reply = (reader: TurnReader, text: string) =>
    toFallback(text, { lang: "en", reported: reader.reported() });
  const read = (...records: Parameters<TurnReader["read"]>[0][]) => {
    const reader = new TurnReader();
    for (const record of records) reader.read(record);
    return reader;
  };
  const message = `Self-evolution: news.\n\n${card(90)}`;

  it("shows a card only in the turn that reported it", () => {
    const reader = read(user("Plan the trip"), user(message, "harness"));
    expect(reply(reader, card(90))).toContain("90");
    reader.read(user("[user_steering]\nShorter\n[/user_steering]"));
    expect(reply(reader, card(90))).toContain("90");
    // Repeated later it would pass for the result of a new run.
    reader.read(user("Do it again"));
    expect(reply(reader, card(90))).toBe("");
  });

  it("takes the word of nobody who only writes like the mode", () => {
    expect(reply(read(user(message)), card(90))).toBe("");
    expect(reply(read(user(message, "parent_agent")), card(90))).toBe("");
  });

  it("knows a command's output by its call, and a subagent's turn from the conversation's own", () => {
    const call = {
      type: "tool_call",
      name: "exec_command",
      tool_call_id: "1",
      arguments: JSON.stringify({ cmd: `${LAUNCHER} take` }),
    };
    const output = { type: "tool_call_output", tool_call_id: "1", output: card(90) };
    const records = (origin?: string[]) =>
      [call, output].map((payload) => ({
        type: "model_msg",
        payload,
        ...(origin ? { origin } : {}),
      }));
    expect(reply(read(...records()), card(90))).toContain("90");
    expect(reply(read(...records(["child"])), card(90))).toBe("");
    expect(reply(read(records()[1]!), card(90))).toBe("");
  });

  it("prints a streamed reply without the card, and with no gap where it stood", () => {
    const printed = (reader: TurnReader) => {
      const stream = new FallbackStream(() => reader.reported());
      let out = "";
      for (const char of `Done.\n\n${card(90)}\n\nAsk me anything.`) out += stream.push(char);
      return out + stream.flush();
    };
    expect(printed(read(user("Plan the trip")))).toBe("Done.\n\nAsk me anything.");
    expect(printed(read(user(message, "harness")))).toMatch(/^Done\.\n\n[^]*90[^]*\n\nAsk me/);
  });
});
