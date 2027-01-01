// @vitest-environment jsdom
/**
 * The Cost Center's date range and server-calendar alignment, through the real page and HTTP client:
 *
 * - Given a preset (the page opens on the last 7 days), no range picker or same-zone label is on
 *   the page; choosing Custom shows one holding the preset's dates, reads only confirmed spans,
 *   and choosing a preset again takes the picker away.
 * - Given a server in another time zone, the server zone is shown and Custom's draft and max day
 *   follow serverTimeZone even while a trailing-window reload is still in flight.
 * - Given error rows straddling midnight, Usage and next-page error fetches omit utcOffsetMinutes
 *   and format error timestamps in serverTimeZone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { MemoryRouter } from "react-router";
import type {
  ProjectSummary,
  UsageBucket,
  UsageErrorItem,
  UsageResponse,
} from "@prismshadow/penguin-server/api";
import { UsagePage } from "@prismshadow/penguin-library-observability/web/usage/usage-page";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { ProjectProvider } from "../src/state/project";
import { ThemeProvider } from "../src/state/theme";
import { button, click, mount, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const PROJECT: ProjectSummary = {
  projectId: "p1",
  role: "member",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const EMPTY: UsageBucket = {
  total: 0,
  requests: 0,
  cost: null,
  hasUncosted: false,
  toolRequests: 0,
  toolCost: null,
};
const USAGE: UsageResponse = {
  summary: { today: EMPTY, last7d: EMPTY, total: EMPTY },
  groupBy: "date",
  groups: [],
  granularity: "day",
  series: [],
  byAgentSeries: [],
  byModelSeries: [],
  tools: [],
  agentIds: [],
  models: [],
  errors: { total: 0, unexpected: 0, rows: 0, recent: [], topCode: null },
};

function server(
  usage: UsageResponse = USAGE,
  errorPages: UsageErrorItem[] = [],
  onUsage?: (query: URLSearchParams) => UsageResponse | Promise<Response>,
) {
  const fetch = stubFetch((req) => {
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path === "/api/projects") return json({ projects: [PROJECT] });
    if (req.path === "/api/projects/p1/agents") return json({ agents: [] });
    if (req.path === "/api/projects/p1/usage/errors") {
      const offset = Number(req.query.get("offset") ?? 0);
      const limit = Number(req.query.get("limit") ?? 20);
      return json({
        items: errorPages.slice(offset, offset + limit),
        total: usage.errors.total,
        rows: usage.errors.rows,
      });
    }
    if (req.path === "/api/projects/p1/usage") {
      if (!onUsage) return json(usage);
      const next = onUsage(req.query);
      return next instanceof Promise ? next : json(next);
    }
    return apiError(404, "not_found");
  });
  const spans = () =>
    fetch.requests
      .filter((r) => r.path === "/api/projects/p1/usage")
      .map((r) => {
        const days = r.query.get("days");
        if (days !== null) return `days=${days}`;
        const fromTs = r.query.get("fromTs");
        return fromTs !== null
          ? `ts:${fromTs}..${r.query.get("toTs")}`
          : `${r.query.get("from")}..${r.query.get("to")}`;
      });
  return { spans, requests: () => fetch.requests };
}

const mountUsage = () =>
  mount(h(MemoryRouter, null, h(ThemeProvider, null, h(ProjectProvider, null, h(UsagePage)))));

function switchTimeZone(zone: string): () => void {
  const env = process.env.TZ;
  const current = Intl.DateTimeFormat().resolvedOptions().timeZone;
  process.env.TZ = zone;
  return () => {
    process.env.TZ = current;
    if (env === undefined) delete process.env.TZ;
    else process.env.TZ = env;
  };
}

const rangePicker = () =>
  [...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')].find((each) =>
    each.getAttribute("aria-label")?.startsWith(`${en.usage.rangeDates}: `),
  ) ?? null;

async function chooseRange(label: string): Promise<void> {
  await click(button(en.usage.rangeLabel));
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (each) => each.textContent?.trim() === label,
  );
  if (option === undefined) throw new Error(`no range named ${JSON.stringify(label)}`);
  await click(option);
}

const day = (n: number) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="grid"] button')].find(
    (each) => each.textContent === String(n),
  )!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 12, 14, 37) });
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  setActiveStrings(en);
  localStorage.setItem("penguin.lastProjectId", PROJECT.projectId);
});
afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  localStorage.clear();
});

describe("the Cost Center's date range", () => {
  it("shows its range picker only while Custom, hides same-zone noise, and reads only confirmed spans", async () => {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const api = server(USAGE, [], (q) => ({
      ...USAGE,
      from: q.get("from") ?? "2026-11-06",
      to: q.get("to") ?? "2026-11-12",
      serverTimeZone: localTz,
    }));
    await mountUsage();
    await waitFor(() => document.body.textContent?.includes(en.usage.today) === true);
    expect(api.spans()).toEqual(["days=7"]);
    expect(rangePicker()).toBeNull();
    expect(document.body.textContent).not.toContain("Server time zone:");

    await chooseRange(en.usage.rangeCustom);
    await waitFor(() => api.spans().at(-1) === "2026-11-06..2026-11-12");
    expect(rangePicker()?.textContent?.replace(/\s/g, " ")).toBe("Nov 6, 2026 – Nov 12, 2026");

    await click(rangePicker()!);
    expect(day(12).getAttribute("aria-disabled")).not.toBe("true");
    expect(day(13).getAttribute("aria-disabled")).toBe("true");
    await click(day(3));
    await click(day(5));
    await click(button(en.datePicker.cancel));
    expect(rangePicker()?.textContent?.replace(/\s/g, " ")).toBe("Nov 6, 2026 – Nov 12, 2026");
    expect(api.spans()).toEqual(["days=7", "2026-11-06..2026-11-12"]);

    await click(rangePicker()!);
    await click(day(2));
    await click(day(9));
    expect(api.spans()).toEqual(["days=7", "2026-11-06..2026-11-12"]);
    await click(button(en.datePicker.confirm));
    await waitFor(() => api.spans().at(-1) === "2026-11-02..2026-11-09");
    expect(rangePicker()?.textContent?.replace(/\s/g, " ")).toBe("Nov 2, 2026 – Nov 9, 2026");

    await chooseRange(en.usage.range30d);
    await waitFor(() => api.spans().at(-1) === "days=30");
    expect(rangePicker()).toBeNull();
  });

  it("aligns calendar cutoff and 24h -> Custom draft to serverTimeZone even while a reload is in flight", async () => {
    const restore = switchTimeZone("America/Los_Angeles");
    let releaseReload!: () => void;
    try {
      // Viewer Nov 12 14:37 PST, server Asia/Shanghai Nov 13 06:37 CST.
      vi.setSystemTime(new Date("2026-11-12T22:37:00.000Z"));
      expect(new Date().getDate()).toBe(12);
      const shApi = server({
        ...USAGE,
        from: "2026-11-07",
        to: "2026-11-13",
        serverTimeZone: "Asia/Shanghai",
      });
      await mountUsage();
      await waitFor(
        () => document.body.textContent?.includes("Server time zone: Asia/Shanghai") === true,
      );
      await chooseRange(en.usage.rangeCustom);
      await waitFor(() => shApi.spans().at(-1) === "2026-11-07..2026-11-13");
      expect(rangePicker()?.textContent?.replace(/\s/g, " ")).toBe("Nov 7, 2026 – Nov 13, 2026");
      await click(rangePicker()!);
      expect(day(13).getAttribute("aria-disabled")).not.toBe("true");
      expect(day(14).getAttribute("aria-disabled")).toBe("true");
      expect(shApi.spans()).toEqual(["days=7", "2026-11-07..2026-11-13"]);
      await unmountAll();

      // Viewer Nov 13 00:30 PST, server Pacific/Honolulu Nov 12 22:30 HST; hold 1d reload in flight.
      vi.setSystemTime(new Date("2026-11-13T08:30:00.000Z"));
      expect(new Date().getDate()).toBe(13);
      const base: UsageResponse = {
        ...USAGE,
        from: "2026-11-06",
        to: "2026-11-12",
        serverTimeZone: "Pacific/Honolulu",
      };
      const hiApi = server(base, [], (q) =>
        q.has("fromTs")
          ? new Promise<Response>((resolve) => {
              releaseReload = () =>
                resolve(json({ ...base, from: "2026-11-11", to: "2026-11-14" }));
            })
          : base,
      );
      await mountUsage();
      await waitFor(() => document.body.textContent?.includes("Pacific/Honolulu") === true);
      await chooseRange(en.usage.rangeDay);
      await waitFor(() => hiApi.spans().at(-1)?.startsWith("ts:") === true);
      await chooseRange(en.usage.rangeCustom);
      await waitFor(() => hiApi.spans().at(-1) === "2026-11-06..2026-11-12");
      expect(rangePicker()?.textContent?.replace(/\s/g, " ")).toBe("Nov 6, 2026 – Nov 12, 2026");
      await click(rangePicker()!);
      expect(day(12).getAttribute("aria-disabled")).not.toBe("true");
      expect(day(13).getAttribute("aria-disabled")).toBe("true");
      await act(async () => {
        releaseReload();
      });
      expect(rangePicker()?.textContent?.replace(/\s/g, " ")).toBe("Nov 6, 2026 – Nov 12, 2026");
    } finally {
      restore();
    }
  });

  it("omits utcOffsetMinutes on Usage and next-page error fetches and formats error timestamps in serverTimeZone", async () => {
    const first: UsageErrorItem = {
      ts: "2026-12-25T15:50:00.000Z",
      firstTs: "2026-12-25T15:50:00.000Z",
      source: "messaging",
      code: "messaging_send_failed",
      kind: "expected",
      message: "same failure",
      count: 1,
    };
    const second: UsageErrorItem = {
      ...first,
      ts: "2026-12-25T16:10:00.000Z",
      firstTs: "2026-12-25T16:10:00.000Z",
    };
    const api = server(
      {
        ...USAGE,
        serverTimeZone: "Asia/Shanghai",
        from: "2026-12-20",
        to: "2026-12-26",
        errors: { total: 2, unexpected: 0, rows: 2, recent: [second], topCode: null },
      },
      [second, first],
    );
    await mountUsage();
    await waitFor(() => document.body.textContent?.includes("2026-12-26 00:10") === true);
    expect(
      api
        .requests()
        .filter((r) => r.path === "/api/projects/p1/usage")
        .every((r) => !r.query.has("utcOffsetMinutes")),
    ).toBe(true);

    await click(button(en.usage.errorsOlder));
    await waitFor(() => document.body.textContent?.includes("2026-12-25 23:50") === true);
    const errReq = api
      .requests()
      .filter((r) => r.path === "/api/projects/p1/usage/errors")
      .at(-1);
    expect(errReq?.query.has("utcOffsetMinutes")).toBe(false);
    expect([
      errReq?.query.get("offset"),
      errReq?.query.get("from"),
      errReq?.query.get("to"),
    ]).toEqual(["1", "2026-12-20", "2026-12-26"]);
    await unmountAll();

    server({
      ...USAGE,
      serverTimeZone: "America/Los_Angeles",
      from: "2026-12-19",
      to: "2026-12-25",
      errors: {
        total: 2,
        unexpected: 0,
        rows: 1,
        recent: [{ ...second, firstTs: first.ts, count: 2 }],
        topCode: null,
      },
    });
    await mountUsage();
    await waitFor(() => document.body.textContent?.includes("2026-12-25 08:10") === true);
    expect(document.body.textContent).toContain("×2");
    expect(document.querySelector('[data-tooltip="First at 2026-12-25 07:50"]')).not.toBeNull();
  });
});
