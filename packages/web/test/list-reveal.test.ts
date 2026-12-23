/**
 * session-grouping.ts unit tests for the sidebar's display windows: how many conversations one
 * list still hides behind its "Show the other N chats" row, and what that row opens.
 *
 * The invariants worth pinning: the hidden count is computed from ONE group's own numbers — with
 * the loaded rows overriding a server total that drifted above reality, so the reveal row can
 * never promise conversations that are not there — and a list is either at its first page or open
 * to its end. One click on a row that says "the other 120" shows the other 120, never ten of
 * them; folding back lands on exactly the first page and never on nothing.
 *
 * Time mode's list, whose buckets are stretches of one list rather than lists of their own:
 * - Given rows in several buckets, the window fills the newest bucket first, stops inside one
 *   bucket, does not draw the buckets past it, and the single count names every row it has
 *   not reached, loaded or not.
 * - Given the list opened, every loaded row of every bucket shows at once, and the count names
 *   only what is still on its way from the server.
 * - Given a folded bucket, its rows spend none of the window (the next rows come into view
 *   and the count leaves them out), and it still holds the rows it opens onto.
 * - Given a window spent exactly at a bucket boundary, the next bucket is not drawn, so a
 *   drawn folded bucket opened never comes up empty.
 * - "Show less" stands only while more than the first page is on screen.
 */
import { describe, expect, it } from "vitest";
import {
  SIDEBAR_PAGE_SIZE,
  firstRows,
  hiddenRowCount,
  revealPlan,
  sectionWindow,
} from "../src/lib/session-grouping";

const seq = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("hiddenRowCount", () => {
  it("counts the loaded rows the display cap hides", () => {
    expect(hiddenRowCount({ shown: 10, loaded: 14, total: 14, fullyLoaded: true })).toBe(4);
  });

  it("counts unfetched rows too while the group's share is not fully loaded", () => {
    expect(hiddenRowCount({ shown: 10, loaded: 10, total: 42, fullyLoaded: false })).toBe(32);
  });

  it("drops a stale total once every Agent of the group is fetched out", () => {
    // The counts refresh only on reload: a total left above reality would otherwise keep a
    // reveal row on screen with nothing behind it.
    expect(hiddenRowCount({ shown: 12, loaded: 12, total: 42, fullyLoaded: true })).toBe(0);
  });

  it("trusts loaded rows over a total that lags behind them", () => {
    expect(hiddenRowCount({ shown: 10, loaded: 13, total: 11, fullyLoaded: false })).toBe(3);
  });

  it("never goes negative when everything is on screen", () => {
    expect(hiddenRowCount({ shown: 8, loaded: 8, total: 8, fullyLoaded: true })).toBe(0);
    expect(hiddenRowCount({ shown: 20, loaded: 8, total: 3, fullyLoaded: false })).toBe(0);
  });
});

describe("revealPlan", () => {
  it("shows one page of a folder whose share is barely fetched, with no way back yet", () => {
    // The reported bug: a fetch that returned 13 rows revealed all 13 at once and then had
    // nothing to fold them back with.
    expect(revealPlan({ open: false, loaded: 13, total: 28, fullyLoaded: false })).toEqual({
      shown: 10,
      hidden: 18,
      canCollapse: false,
    });
  });

  it("opens to every row in one click: a label naming 120 hides none of them after it", () => {
    // The reported fault: "Show the other 120" showed ten, twelve times over.
    expect(revealPlan({ open: true, loaded: 130, total: 130, fullyLoaded: true })).toEqual({
      shown: 130,
      hidden: 0,
      canCollapse: true,
    });
  });

  it("counts what is still on its way while an opened folder's rows are being fetched", () => {
    expect(revealPlan({ open: true, loaded: 14, total: 130, fullyLoaded: false })).toEqual({
      shown: 14,
      hidden: 116,
      canCollapse: true,
    });
  });

  it("offers no collapse on a folder that fits in its first page", () => {
    for (const open of [false, true]) {
      expect(
        revealPlan({
          open,
          loaded: SIDEBAR_PAGE_SIZE,
          total: SIDEBAR_PAGE_SIZE,
          fullyLoaded: true,
        }),
      ).toEqual({ shown: SIDEBAR_PAGE_SIZE, hidden: 0, canCollapse: false });
    }
  });

  it("reveals the eleventh row of eleven and stops", () => {
    // Ten show, the reveal row names the single row it hides (the label's singular branch), and
    // one click lands on 11 with nothing more to reveal.
    expect(revealPlan({ open: false, loaded: 10, total: 11, fullyLoaded: false })).toEqual({
      shown: 10,
      hidden: 1,
      canCollapse: false,
    });
    expect(revealPlan({ open: true, loaded: 11, total: 11, fullyLoaded: true })).toEqual({
      shown: 11,
      hidden: 0,
      canCollapse: true,
    });
  });

  it("folds back to the first page and not to nothing", () => {
    // What "show less" leaves behind: one page again while every fetched row stays in memory,
    // with the reveal row back, naming the rest — rather than an emptied list.
    expect(revealPlan({ open: false, loaded: 28, total: 28, fullyLoaded: true })).toEqual({
      shown: SIDEBAR_PAGE_SIZE,
      hidden: 18,
      canCollapse: false,
    });
  });

  it("drops a stale total once every contributing Agent is fetched out", () => {
    // Same clause hiddenRowCount applies: counts refresh only on reload, and a folder must
    // not keep a reveal row standing over rows that no longer exist.
    expect(revealPlan({ open: false, loaded: 10, total: 42, fullyLoaded: true })).toEqual({
      shown: 10,
      hidden: 0,
      canCollapse: false,
    });
  });
});

describe("firstRows", () => {
  it("shows the first rows and, past them, only the ones kept", () => {
    expect(firstRows(seq(30), 10, (n) => n === 24 || n === 3)).toEqual([...seq(10), 24]);
    expect(firstRows(seq(30), 10)).toEqual(seq(10));
    expect(firstRows(seq(4), 10, (n) => n === 24)).toEqual(seq(4));
  });
});

describe("sectionWindow (time mode's list)", () => {
  /** Rows labelled by bucket and position, so a window's contents read off directly. */
  const rows = (bucket: string, n: number) => seq(n).map((i) => `${bucket}${i}`);
  const open = (r: string[]) => ({ rows: r, folded: false });
  const folded = (r: string[]) => ({ rows: r, folded: true });

  it("fills the newest bucket first, stops inside one, and counts every row it has not reached", () => {
    // 43 conversations in the Project, 25 of them loaded so far.
    const w = sectionWindow({
      sections: [open(rows("d", 4)), open(rows("m", 9)), open(rows("e", 12))],
      open: false,
      total: 43,
      fullyLoaded: false,
    });
    expect(w.rows).toEqual([rows("d", 4), rows("m", 6), null]);
    expect(w.shown).toBe(10);
    expect(w.hidden).toBe(33);
    expect(w.canCollapse).toBe(false);
  });

  it("opened, shows every loaded row of every bucket and counts only what is still to come", () => {
    const sections = [open(rows("d", 4)), open(rows("m", 9)), open(rows("e", 12))];
    const waiting = sectionWindow({ sections, open: true, total: 43, fullyLoaded: false });
    expect(waiting.rows).toEqual([rows("d", 4), rows("m", 9), rows("e", 12)]);
    expect(waiting.shown).toBe(25);
    expect(waiting.hidden).toBe(18);
    expect(waiting.canCollapse).toBe(true);
    const done = sectionWindow({
      sections: [open(rows("d", 4)), open(rows("m", 9)), open(rows("e", 30))],
      open: true,
      total: 43,
      fullyLoaded: true,
    });
    expect(done.rows.flat()).toHaveLength(43);
    expect(done.hidden).toBe(0);
  });

  it("spends none of the window on a folded bucket and leaves its rows out of the count", () => {
    const w = sectionWindow({
      sections: [folded(rows("d", 14)), open(rows("m", 9)), open(rows("e", 12))],
      open: false,
      total: 35,
      fullyLoaded: true,
    });
    // The folded bucket keeps the rows it opens onto; the next ten rows come into view below.
    expect(w.rows).toEqual([rows("d", 10), rows("m", 9), rows("e", 1)]);
    expect(w.shown).toBe(10);
    expect(w.hidden).toBe(35 - 10 - 14);
  });

  it("does not draw the bucket after a window spent exactly at a boundary", () => {
    // Were the folded bucket drawn here, opening it would leave it a header over no rows.
    const w = sectionWindow({
      sections: [open(rows("d", 10)), folded(rows("m", 9)), open(rows("e", 12))],
      open: false,
      total: 31,
      fullyLoaded: true,
    });
    expect(w.rows).toEqual([rows("d", 10), null, null]);
    expect(w.hidden).toBe(21);
  });

  it("draws a kept row past the window's edge, under its own bucket, and counts it as shown", () => {
    const w = sectionWindow({
      sections: [open(rows("d", 12)), open(rows("m", 9)), open(rows("e", 12))],
      open: false,
      total: 33,
      fullyLoaded: true,
      keep: (row) => row === "e7",
    });
    expect(w.rows).toEqual([rows("d", 10), null, ["e7"]]);
    expect(w.hidden).toBe(22);
  });

  it("offers Show less only while more than the first page is on screen", () => {
    const raised = { open: true, total: 30, fullyLoaded: true };
    expect(
      sectionWindow({ ...raised, sections: [open(rows("d", 15)), open(rows("m", 15))] })
        .canCollapse,
    ).toBe(true);
    // The list is open, but folding the first bucket left fewer than a page to fold back.
    expect(
      sectionWindow({ ...raised, sections: [folded(rows("d", 22)), open(rows("m", 8))] })
        .canCollapse,
    ).toBe(false);
  });

  it("drops a stale total once every Agent is fetched out", () => {
    const w = sectionWindow({
      sections: [open(rows("d", 4))],
      open: false,
      total: 9,
      fullyLoaded: true,
    });
    expect(w.hidden).toBe(0);
  });
});
