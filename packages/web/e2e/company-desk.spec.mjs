/**
 * An employee's desk without messages: who sits there, over the tickets they have open.
 *
 * - Given an employee with long duties, in any window from 900 down to 420 px high and on a phone,
 *   when the tickets arrive after the person, then the person stands where they stood.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { openShellPage, shellPages } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const SIZES = [
  [1200, 900],
  [1200, 700],
  [1200, 560],
  [1200, 420],
  [390, 844],
];

test("the tickets arrive under the person and move nobody", async ({ page }) => {
  test.setTimeout(150_000);
  const pages = await shellPages(page, `companydesk${process.pid}`, "password123");
  const overview = pages.find(({ name }) => name === "company overview");
  const [, , project, org] = overview.path.split("/");
  const path = `/api/projects/${project}/organizations/${org}`;
  const read = async (what) => (await page.request.get(`${BASE}${path}/${what}`)).json();
  // The chief's desk opens with a message; that of somebody hired is empty.
  const hired = await page.request.post(`${BASE}${path}/employees`, {
    data: {
      title: "Tide keeper",
      reportsTo: (await read("chart")).employees[0].agentId,
      newAgent: { agentId: "tide_keeper" },
      duties: "Reads the tide gauges and writes the table every morning. ".repeat(5),
    },
  });
  expect(hired.ok(), await hired.text()).toBeTruthy();
  const [chart, tickets] = [await read("chart"), await read("tickets")];
  const employee = chart.employees.find(({ agentId }) => agentId === "tide_keeper");
  const ticket = (n) => ({
    ticketId: `T-${n}`,
    title: `Check gauge ${n}`,
    status: "in_progress",
    owner: `agent:${employee.agentId}`,
    notify: [],
    priority: "normal",
    sessions: [],
    running: false,
    cost: 0,
  });
  tickets.columns.in_progress = [1, 2, 3, 4].map(ticket);

  const socket = await watchSocket(page);
  let gate, arrive;
  socket.answer("GET", `${path}/tickets`, async () => {
    await gate;
    return { status: 200, body: tickets };
  });
  await setAccountPrefs(page.request, { lang: "en", workMode: "company" });

  // The organization is the one last opened.
  await openShellPage(page, overview);

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    gate = new Promise((resolve) => (arrive = resolve));
    const asked = socket.nextCall((call) => call.path === `${path}/tickets`);
    await page.goto(`${BASE}/chat/${employee.desk.sessionId}`);
    const duties = page.getByText("Reads the tide gauges").filter({ visible: true }).first();
    const top = () => duties.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const rows = page.getByRole("button", { name: /^Check gauge/ });
    await expect(duties).toBeVisible({ timeout: 60_000 });
    await asked;
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await expect(rows).toHaveCount(0);
    const before = await top();
    arrive();
    await expect(rows).toHaveCount(3);
    await page.waitForTimeout(400);
    expect.soft(await top(), `${width} × ${height}`).toBe(before);
  }
});
