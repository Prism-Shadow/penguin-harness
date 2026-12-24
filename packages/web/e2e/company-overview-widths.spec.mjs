/**
 * The company's overview at every width.
 *
 * - Given an inbox with something of every kind and the largest text, in Chinese or English, when
 *   the window goes from 1440 down to 390 px and back, then the page never scrolls sideways, and the
 *   inbox's filter shows each of its options whole, inside the page, on one row wherever one row
 *   has the room, whichever way the window came.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { openShellPage, shellPages } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
/** Every 40 px, and the two widths at which the filter once stood past the page's edge. */
const DOWN = [...Array.from({ length: 27 }, (_, i) => 1440 - 40 * i), 790, 390].sort(
  (a, b) => b - a,
);
const WIDTHS = [...DOWN, ...DOWN.toReversed()];

/** The organization as the server has it, with work going on and an inbox to read. */
function busy(detail) {
  const time = new Date().toISOString();
  const ticket = (n, more) => ({
    ticketId: `T-${n}`,
    title: `Fold boat ${n}`,
    status: "in_progress",
    owner: "user",
    notify: [],
    priority: "normal",
    sessions: [],
    running: false,
    cost: 0,
    ...more,
  });
  return {
    ...detail,
    employeeCount: 5,
    board: { ...detail.board, in_progress: 2, done: 1 },
    inbox: {
      mentions: [{ id: "m1", time, sender: "user", text: "@all dry", mentions: ["all"], hop: 0 }],
      blockedTickets: [ticket(1, { blocked: "No paper left", blockedBy: "user" })],
      doneTickets: [ticket(2, { status: "done", closedAt: time })],
    },
  };
}

test("the overview fits its window at every width with the largest text", async ({ page }) => {
  test.setTimeout(150_000);
  const pages = await shellPages(page, `overviewwidths${process.pid}`, "password123");
  const overview = pages.find(({ name }) => name === "company overview");
  const [, , project, org] = overview.path.split("/");
  const path = `/api/projects/${project}/organizations/${org}`;
  const detail = busy(await (await page.request.get(BASE + path)).json());
  const socket = await watchSocket(page);
  socket.answer("GET", path, { status: 200, body: detail });

  for (const lang of ["zh", "en"]) {
    await setAccountPrefs(page.request, { lang, textSize: "xl" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openShellPage(page, overview);
    const filter = page.locator('[data-slot="section-action"] [data-slot="segmented"]');
    await expect(filter.getByRole("radio").first()).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(60);
      const past = await filter.evaluate((well) => {
        const frame = well.closest('[data-slot="page-frame"]');
        const edge = frame.getBoundingClientRect();
        const options = [...well.querySelectorAll('[data-slot="segmented-item"]')];
        // A label's own width: in two rows the options are stretched.
        const wide = Math.max(
          ...options.map((el) => {
            const label = document.createRange();
            label.selectNodeContents(el);
            const { paddingLeft, paddingRight } = getComputedStyle(el);
            const inset = parseFloat(paddingLeft) + parseFloat(paddingRight) + 2;
            return label.getBoundingClientRect().width + inset;
          }),
        );
        const oneRow = options.length * (wide + 3) + 3;
        const room = well.closest('[data-slot="section-header"]').clientWidth;
        return [
          ...(frame.scrollWidth > frame.clientWidth
            ? [`the page scrolls by ${frame.scrollWidth - frame.clientWidth}`]
            : []),
          ...(well.hasAttribute("data-wrap") && oneRow + 2 < room
            ? [`two rows, though one of ${Math.round(oneRow)} px fits in ${room}`]
            : []),
          ...options
            .filter((el) => {
              const { left, right } = el.getBoundingClientRect();
              const cut = el.scrollWidth > el.clientWidth + 1;
              return cut || left < edge.left - 1 || right > edge.right + 1;
            })
            .map((el) => `${el.textContent} is not whole`),
        ];
      });
      expect.soft(past, `${lang} at ${width}`).toEqual([]);
    }
  }
});
