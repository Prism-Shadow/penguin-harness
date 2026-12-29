/**
 * The chat page's direct lookup of the routed Session (features/chat/route-probe.ts), driven
 * the way the page's effect drives it: each run first tells the probe which Session the route
 * names and whether the Session list is still loading, then asks for a lookup.
 *
 * - Given a lookup in flight, when the effect re-runs (the list churning), no second lookup is
 *   sent for the same Session.
 * - Given the lookup finds the Session, the page receives the row, told whether the list was
 *   still loading when it arrived (the page then holds the row back from the list).
 * - Given a lookup that fails while the list is still loading, nothing is decided; when the
 *   list settles, the effect asks again, and that failure says the Session is gone.
 * - Given the list could not be read, it never settles, and a lookup that fails is told at once:
 *   the page says so instead of loading for ever.
 * - Given a lookup sent while the list was loading that fails after the list settled, the
 *   Session is gone: a deep link to a deleted Session leaves the skeleton.
 * - Given an answer the page may not show (a Session of another Project) after the list
 *   settled, the Session is gone.
 * - Given the Session is gone, the page is told why: the lookup's rejection (a 404 there is
 *   what makes the page say the Session does not exist), or none for an answer it may not show.
 * - Given the route moved to another Session before a lookup settled, its answer changes
 *   nothing.
 */
import { describe, expect, it } from "vitest";
import { RouteProbe } from "@prismshadow/penguin-library-session/web/chat/route-probe";

interface Lookup {
  key: string;
  resolve(row: string | null): void;
  reject(err: unknown): void;
}

/** A page with the probe: `effect` is one run of its effect, `lookups` what it sent. */
function page() {
  const probe = new RouteProbe();
  const lookups: Lookup[] = [];
  const found: { row: string; listLoading: boolean }[] = [];
  const gone: string[] = [];
  const causes: unknown[] = [];
  const effect = (key: string | null, listLoading: boolean, listFailed = false) => {
    probe.track(key, listLoading, listFailed);
    if (key === null) return;
    probe.run(
      key,
      () => new Promise<string | null>((resolve, reject) => lookups.push({ key, resolve, reject })),
      {
        found: (row, listLoading) => found.push({ row, listLoading }),
        gone: (cause) => {
          gone.push(key);
          causes.push(cause);
        },
      },
    );
  };
  return { effect, lookups, found, gone, causes };
}

/** Lets a settled lookup's handlers run. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const notFound = new Error("404 not_found");

describe("the routed Session's direct lookup", () => {
  it("sends one lookup per Session however often the effect re-runs while it is in flight", () => {
    const p = page();
    p.effect("p:s1", true);
    p.effect("p:s1", true);
    p.effect("p:s1", false);
    expect(p.lookups.map((l) => l.key)).toEqual(["p:s1"]);
  });

  it("hands the page the row the lookup found, and whether the list was still loading", async () => {
    const p = page();
    p.effect("p:s1", true);
    p.lookups[0]!.resolve("row s1");
    await flush();
    expect(p.found).toEqual([{ row: "row s1", listLoading: true }]);
    expect(p.gone).toEqual([]);
    const q = page();
    q.effect("p:s1", true);
    q.effect("p:s1", false);
    q.lookups[0]!.resolve("row s1");
    await flush();
    expect(q.found).toEqual([{ row: "row s1", listLoading: false }]);
  });

  it("decides nothing on a failure while the list loads, and asks again once it has settled", async () => {
    const p = page();
    p.effect("p:s1", true);
    p.lookups[0]!.reject(notFound);
    await flush();
    expect(p.gone).toEqual([]);
    // The list settles: the effect re-runs, and a second lookup goes out.
    p.effect("p:s1", false);
    expect(p.lookups).toHaveLength(2);
    p.lookups[1]!.reject(notFound);
    await flush();
    expect(p.gone).toEqual(["p:s1"]);
  });

  it("tells a failure while the list could not be read", async () => {
    const p = page();
    p.effect("p:s1", true, true);
    p.lookups[0]!.reject(notFound);
    await flush();
    expect(p.causes).toEqual([notFound]);
    // Found all the same: the list is still the one to take the row later.
    p.effect("p:s1", true, true);
    p.lookups[1]!.resolve("row s1");
    await flush();
    expect(p.found).toEqual([{ row: "row s1", listLoading: true }]);
  });

  it("takes a failure that arrives after the list settled as gone, though the lookup left while it loaded", async () => {
    const p = page();
    p.effect("p:s1", true);
    // The list settles while the lookup is still out: the effect re-runs and sends nothing.
    p.effect("p:s1", false);
    p.lookups[0]!.reject(notFound);
    await flush();
    // Nothing re-runs the effect after this, so a verdict missed here is never reached.
    expect(p.gone).toEqual(["p:s1"]);
    expect(p.lookups).toHaveLength(1);
  });

  it("takes an answer the page may not show, once the list has settled, as gone", async () => {
    const p = page();
    p.effect("p:s1", false);
    p.lookups[0]!.resolve(null);
    await flush();
    expect(p.found).toEqual([]);
    expect(p.gone).toEqual(["p:s1"]);
  });

  it("tells the page why the Session is gone: the lookup's rejection, or none for a row it may not show", async () => {
    const p = page();
    p.effect("p:s1", false);
    p.lookups[0]!.reject(notFound);
    await flush();
    expect(p.causes).toEqual([notFound]);
    const q = page();
    q.effect("p:s1", false);
    q.lookups[0]!.resolve(null);
    await flush();
    expect(q.causes).toEqual([null]);
  });

  it("drops the answer about a Session the route has since left", async () => {
    const p = page();
    p.effect("p:s1", false);
    p.effect("p:s2", false);
    p.lookups[0]!.reject(notFound);
    p.lookups[1]!.resolve("row s2");
    await flush();
    expect(p.gone).toEqual([]);
    expect(p.found.map((f) => f.row)).toEqual(["row s2"]);
    // And a found row for the Session left behind is not shown in place of the routed one.
    const q = page();
    q.effect("p:s1", false);
    q.effect(null, false);
    q.lookups[0]!.resolve("row s1");
    await flush();
    expect(q.found).toEqual([]);
  });
});
