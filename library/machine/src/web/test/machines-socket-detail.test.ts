/**
 * The Machines page's unfolded record, and the socket line in it in particular
 * (library/machine/src/web/machines-page.tsx).
 *
 * The socket fact has its own derivation (`socketReading`, machines-view.test.ts) — which state
 * reads as which word and which tone. This is the other half of acceptance: that the card
 * actually SHOWS it, with how long the state has held and the transport's own words beside the
 * word, that a socket needing attention carries the tone's ink, and that a machine with no
 * socket gets no line at all rather than a misleading "connected".
 *
 * The layer is the record component itself, rendered to static markup (react-dom/server) —
 * this package's Node environment has no DOM, but it has markup, which is the harness the
 * markdown, message-stream and field-mark tests already use. The page's own polling hands the
 * fresh fact in; nothing here renders the page or its effects.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MachineInfo, MachineSocketFact } from "@prismshadow/penguin-library-machine/contract";
import { MachineSocketRow as MachineRecord } from "@prismshadow/penguin-library-machine/web/machine-detail-dialog";
import { TONE_INK as toneInk } from "@prismshadow/penguin-library-machine/web/machine-steps";
import { formatRelativeShort, setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";

afterEach(() => setActiveStrings(zh));

const NAS = "2026-08-24T12:00:00.000Z";

const machine = (socket: MachineSocketFact | null): MachineInfo => ({
  id: "ssh:nas",
  alias: "nas",
  machineId: "noeSE0FFHhNXl2J5",
  installed: { version: "9.9.9", at: NAS },
  local: false,
  connection: { pid: 4242 },
  socket,
  api: null,
  root: "$HOME/.penguin/data",
  status: { state: "running", checkedAt: NAS, port: 7364 },
});

const record = (socket: MachineSocketFact | null, locale: "zh" | "en" = "en"): string => {
  setActiveStrings(locale === "en" ? en : zh);
  return renderToStaticMarkup(createElement(MachineRecord, { machine: machine(socket), locale }));
};

describe("the Machines record's socket line", () => {
  it("shows the state, how long it has held, and the transport's own words", () => {
    // Five and a half minutes back: the compact relative form floors to whole minutes, so the
    // reading is "5m" whenever the test runs, and the exact instant rides the line's `time`
    // (its hover says it in words).
    const since = new Date(Date.now() - 5 * 60_000 - 30_000).toISOString();
    const html = record({
      state: "failed",
      since,
      detail: "connect ECONNREFUSED 10.0.0.7:7364",
    });
    expect(html).toContain(en.machines.detailSocket);
    // The instant is the app's own compact relative form (lib/format's formatRelativeShort, the
    // one the sidebar and the proposal list read), so "how long" is on the line — not a second
    // convention invented for this page.
    expect(html).toContain(`${en.machines.socket.failed} · ${formatRelativeShort(since, "en")}`);
    expect(html).toContain(`<time dateTime="${since}"`);
    expect(html).toContain("connect ECONNREFUSED 10.0.0.7:7364");
  });

  it("carries the tone's ink when the socket names something to act on, and none when it does not", () => {
    expect(record({ state: "failed", since: NAS })).toContain(toneInk.danger);
    expect(record({ state: "refused", since: NAS })).toContain(toneInk.attention);
    // A live handshake is contact, not a verdict: no alert ink on the line.
    const connected = record({ state: "connected", since: NAS });
    expect(connected).toContain(`${en.machines.socket.connected} · `);
    expect(connected).not.toContain(toneInk.danger);
    expect(connected).not.toContain(toneInk.attention);
  });

  it("writes no socket line where the server reported no socket", () => {
    // `local`, and every machine until a stream has asked: the line is absent rather than
    // reading "connected" off an absent fact.
    expect(record(null)).not.toContain(en.machines.detailSocket);
  });

  it("reads in the active language, like the rest of the detail list", () => {
    const socket: MachineSocketFact = { state: "dialling", since: NAS };
    expect(record(socket, "zh")).toContain(zh.machines.detailSocket);
    expect(record(socket, "zh")).toContain(zh.machines.socket.dialling);
    expect(record(socket, "en")).toContain(en.machines.socket.dialling);
    expect(record(socket, "en")).not.toContain(zh.machines.socket.dialling);
  });
});
