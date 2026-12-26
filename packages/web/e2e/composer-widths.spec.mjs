/**
 * The message box and the row under it at every width of the conversation's column (the kit's
 * PromptInput and PromptInputDetails, session-details.tsx).
 *
 * - Given an Agent, a folder, a model and a machine with long names, when the column goes from
 *   280 to 900 px in steps of 8, by the window and by dragging the side panel's edge, nothing in
 *   the row or the box is cut at an edge, stands over its neighbour or scrolls sideways. A name
 *   is whole, or shortened with an ellipsis after some eight letters, or left to its mark. The
 *   gauge's figure is whole at every width, and so is a model's name of ordinary length wherever
 *   the column is at least 320 px.
 * - As the gauge goes from 0% to 24%, the model beside it stays where it is.
 * - The hint in the empty box is whole, in one of its lengths, never cut in a word.
 * - A name the row shortened or left out is read whole on hover, and a machine out of reach says
 *   so in words at every width.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const STEP = 8;
const PANE = "[data-pane]";
const ROW = `${PANE} [data-slot="prompt-input-details"]`;
const TEXT = `${PANE} [data-slot="composer"] textarea`;
const AGENT = "Release notes and changelog reviewer";
const FOLDER = "quarterly-report-drafts-and-sources";
const MACHINE = "gpu-cluster-login-node-07";
const model = { provider: "deepseek", modelId: "deepseek-flash" };
const machineId = "office";
const remote = "/server/" + machineId;
const ok = (body) => ({ status: 200, body });

const office = (connected) => ({
  machineId,
  id: "ssh:" + MACHINE,
  alias: MACHINE,
  local: false,
  member: true,
  installed: { version: "1", at: "2026-12-01T00:00:00Z" },
  connection: connected ? { pid: 1 } : null,
  socket: null,
  api: null,
  status: null,
  root: "/tmp",
});

/** A conversation in a folder and with an Agent of long names, on a machine of one. */
async function conversation(page, lang, { displayName } = {}) {
  let connected = true;
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang, initialPasswordBannerDismissed: true });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const project = "/api/projects/" + projects[0].projectId;
  const row = {
    ...model,
    apiKey: "sk-mock",
    baseUrl: process.env.MOCK_URL,
    contextWindow: 1000000,
    ...(displayName ? { displayName } : {}),
  };
  const put = await page.request.put(project + "/models", {
    data: { defaultModel: model, models: [row] },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const agentId = "release_reviewer";
  const agent = await page.request.post(project + "/agents", { data: { agentId, name: AGENT } });
  expect([200, 201, 409], await agent.text()).toContain(agent.status());
  const workspace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e2e-widths-")), FOLDER);
  fs.mkdirSync(workspace);
  const created = await page.request.post(`${project}/agents/${agentId}/sessions`, {
    data: { ...model, workspace },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { sessionId } = (await created.json()).session;

  const socket = await watchSocket(page, {
    forwardPath: (p) => (p.startsWith(remote + "/api/") ? p.slice(remote.length) : p),
  });
  socket.answer("GET", project + "/machines", () =>
    ok({ machines: [office(connected)], imageVersion: "1", job: null, jobs: [] }),
  );
  const listed = (keep) => async (call) => {
    const res = await page.request.post(project + "/sessions/batch", { data: call.body });
    const body = await res.json();
    for (const result of body.results ?? [])
      if (result.ok) result.sessions = result.sessions.filter((s) => keep(s.sessionId));
    return { status: res.status(), body };
  };
  socket.answer(
    "POST",
    project + "/sessions/batch",
    listed((id) => id !== sessionId),
  );
  socket.answer(
    "POST",
    remote + project + "/sessions/batch",
    listed((id) => id === sessionId),
  );

  await page.goto("/chat/new");
  await page.locator(`button[data-session-id="${sessionId}"]:visible`).click();
  await expect(page.locator(ROW)).toContainText(MACHINE);
  // The model comes a moment after the machine.
  await expect(page.locator(`${ROW} [data-slot="model-selector-logo"]`)).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return {
    loseMachine() {
      connected = false;
      socket.emit("/api/events", "server_event", { type: "machines_changed" });
    },
  };
}

/** What is wrong with the box and its row as drawn now, with the gauge at each figure. */
const look = (page, gauges) =>
  page.evaluate(async (gauges) => {
    // After the frame is painted: the row takes in a new width between the frame's script and that.
    const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    // Between a phone's shell and a window's the page is built again.
    let pane;
    for (let tries = 0; tries < 600; tries++) {
      pane = [...document.querySelectorAll("[data-pane]")].find(
        (el) => el.querySelector('[data-slot="prompt-input-details"]')?.offsetWidth,
      );
      if (pane) break;
      await frame();
    }
    const row = pane.querySelector('[data-slot="prompt-input-details"]');
    const box = pane.querySelector('[data-slot="prompt-input-group"], .pk-prompt-input-group');
    const text = box.querySelector("textarea");
    const faults = [];
    const inside = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5;
    const shown = (el) => el.getClientRects().length > 0 && el.getBoundingClientRect().width > 1;
    const wide = (node, from, to) => {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      return range.getBoundingClientRect();
    };
    const said = (item) => item.textContent.trim().slice(0, 24);

    const check = (figure) => {
      const edge = row.getBoundingClientRect();
      if (row.scrollWidth > row.clientWidth) faults.push(`${figure}: the row scrolls sideways`);
      const items = [...row.children].filter(shown);
      items.forEach((item, i) => {
        const at = item.getBoundingClientRect();
        if (!inside(at, edge)) faults.push(`${figure}: "${said(item)}" leaves the row`);
        const next = items[i + 1]?.getBoundingClientRect();
        if (next && at.right > next.left + 0.5)
          faults.push(`${figure}: "${said(item)}" stands over the next`);
        if (
          !item.querySelector("svg, img, [data-slot=agent-avatar]") &&
          item.innerText.trim() === ""
        )
          faults.push(`${figure}: "${said(item)}" shows nothing`);
        const words = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        for (let node = words.nextNode(); node; node = words.nextNode()) {
          const letters = node.data.trim();
          const holder = node.parentElement;
          if (letters === "" || !shown(holder) || holder.closest(".sr-only, [data-gone]")) continue;
          const whole = wide(node, 0, node.length);
          let clip = holder;
          while (clip !== item && getComputedStyle(clip).overflowX === "visible")
            clip = clip.parentElement;
          const room = clip.getBoundingClientRect();
          if (whole.right <= room.right + 0.5) continue;
          if (getComputedStyle(clip).textOverflow !== "ellipsis")
            faults.push(`${figure}: "${letters}" is cut without an ellipsis`);
          else if (room.width < wide(node, 0, Math.min(7, node.length)).width)
            faults.push(`${figure}: "${letters}" is cut to a few letters`);
        }
      });
    };

    const label = [...row.lastElementChild.querySelectorAll("*")].find(
      (el) => /^\d+%$|^–$/.test(el.textContent.trim()) && el.children.length === 0,
    );
    const before = label?.textContent;
    const beside = row.lastElementChild.previousElementSibling;
    let stood;
    for (const figure of gauges) {
      // The words alone decide the row's width, so the figure is set as it would be drawn.
      label.firstChild.data = figure;
      await frame();
      await frame();
      check(figure);
      if (!shown(label) || label.scrollWidth > label.clientWidth + 1)
        faults.push(`${figure}: the figure is cut`);
      // Up to 99% the figure has its room from the start.
      const at = [beside.getBoundingClientRect().left, wide(label.firstChild, 0, 1).left];
      stood ??= at;
      if (figure.length <= 3 && at.some((left, i) => Math.abs(left - stood[i]) > 0.5))
        faults.push(`${figure}: "${said(beside)}" or the figure moves as it grows`);
    }
    if (label) label.firstChild.data = before;

    const edge = box.getBoundingClientRect();
    const controls = [...box.querySelectorAll("button, textarea")]
      .filter(shown)
      .map((el) => [el.getAttribute("aria-label") ?? el.tagName, el.getBoundingClientRect()]);
    controls.forEach(([name, at], i) => {
      if (!inside(at, edge)) faults.push(`"${name}" leaves the box`);
      for (const [other, to] of controls.slice(i + 1)) {
        const across = Math.min(at.right, to.right) - Math.max(at.left, to.left);
        const down = Math.min(at.bottom, to.bottom) - Math.max(at.top, to.top);
        if (across > 0.5 && down > 0.5) faults.push(`"${name}" stands over "${other}"`);
      }
    });
    if (text.value === "") {
      const style = getComputedStyle(text);
      const pen = document.createElement("canvas").getContext("2d");
      pen.font = style.font;
      const room =
        text.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (pen.measureText(text.placeholder).width > room + 0.5)
        faults.push(`the hint "${text.placeholder}" is cut`);
    }
    const page = document.scrollingElement;
    if (page.scrollWidth > page.clientWidth) faults.push("the page scrolls sideways");
    return {
      column: pane.querySelector('[data-slot="prompt-input-dock"]').offsetWidth,
      hint: text.placeholder,
      model: row.lastElementChild.previousElementSibling.innerText.trim(),
      faults,
    };
  }, gauges);

const FIGURES = ["–", "0%", "9%", "24%", "100%"];

function judge(seen, name, narrowest) {
  const wrong = seen
    .filter((s) => s.faults.length > 0)
    .map((s) => `${s.column} px: ${s.faults.join("; ")}`);
  expect(wrong, wrong.join("\n")).toEqual([]);
  const columns = seen.map((s) => s.column);
  expect(Math.min(...columns), "the narrowest column seen").toBeLessThanOrEqual(narrowest);
  expect(Math.max(...columns), "the widest column seen").toBeGreaterThanOrEqual(880);
  for (const s of seen)
    if (s.column >= 320) expect(s.model, `the model's name at ${s.column} px`).toContain(name);
}

for (const lang of ["zh", "en"]) {
  test(`nothing of the box or its row is cut as the window narrows (${lang})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1240, height: 800 });
    await conversation(page, lang);
    const seen = [];
    for (let width = 1240; width >= 280; width -= STEP) {
      await page.setViewportSize({ width, height: 800 });
      seen.push(await look(page, FIGURES));
    }
    judge(seen, "V4.1 Flash", 280);
    expect(new Set(seen.map((s) => s.hint)).size, "the hint has a shorter form").toBeGreaterThan(1);
  });

  test(`nothing of the box or its row is cut as the side panel is dragged wider (${lang})`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1600, height: 800 });
    await conversation(page, lang);
    await page.getByTestId("dock-toggle-right").filter({ visible: true }).click();
    const edge = page
      .locator('[data-testid="dock-resizer"][aria-orientation="vertical"]')
      .filter({ visible: true });
    const seen = [];
    // The panel is half the window at most, so each window shows a part of the column's range.
    for (const window of [1600, 1240]) {
      await page.setViewportSize({ width: window, height: 800 });
      let at;
      await expect
        .poll(async () => {
          const was = at?.x;
          at = await edge.boundingBox();
          return at !== null && at.x === was;
        }, "the panel's edge has come to rest")
        .toBe(true);
      const y = at.y + at.height / 2;
      await page.mouse.move(at.x + at.width / 2, y);
      await page.mouse.down();
      for (let x = window - 300; x > 560; x -= STEP) {
        await page.mouse.move(x, y);
        seen.push(await look(page, FIGURES));
      }
      await page.mouse.up();
      seen.push(await look(page, FIGURES));
    }
    // A conversation beside the panel keeps 480 px; the window's pass goes under that.
    judge(seen, "V4.1 Flash", 490);
  });
}

test("a model's long name is shortened with an ellipsis and read whole on hover", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const displayName = "Qwen3.5 Coder 480B A35B Instruct Thinking Preview";
  await page.setViewportSize({ width: 1240, height: 800 });
  await conversation(page, "en", { displayName });
  const seen = [];
  for (let width = 1240; width >= 280; width -= STEP * 2) {
    await page.setViewportSize({ width, height: 800 });
    seen.push(await look(page, ["100%"]));
  }
  const wrong = seen
    .filter((s) => s.faults.length > 0)
    .map((s) => `${s.column} px: ${s.faults.join("; ")}`);
  expect(wrong, wrong.join("\n")).toEqual([]);

  await page.setViewportSize({ width: 420, height: 800 });
  const items = page.locator(`${ROW} > :not(.sr-only)`);
  for (const [i, whole] of [AGENT, FOLDER, MACHINE].entries()) {
    await items.nth(i).hover();
    await expect(
      page.locator('[data-slot="tooltip-content"]').filter({ hasText: whole }),
    ).toBeVisible();
    await page.mouse.move(5, 5);
  }
  await items.nth((await items.count()) - 2).hover();
  await expect(
    page.locator('[data-slot="tooltip-content"]').filter({ hasText: displayName }),
  ).toBeVisible();
});

test("a machine out of reach says so in words, and the row still fits", async ({ page }) => {
  await page.setViewportSize({ width: 1240, height: 800 });
  const { loseMachine } = await conversation(page, "en");
  loseMachine();
  const fact = page.locator(`${ROW} [data-slot="session-machine"]`);
  for (const width of [1240, 900, 700, 480, 390, 320, 280]) {
    await page.setViewportSize({ width, height: 800 });
    const { faults } = await look(page, ["100%"]);
    expect(faults, `${width} px: ${faults.join("; ")}`).toEqual([]);
    const word = await fact.getByText("Stopped", { exact: true }).boundingBox();
    if (width >= 390) expect(word.width, `the state's word at ${width} px`).toBeGreaterThan(20);
  }
});

test("the row gives way in the frame that first narrows it, when the panel opens or the window does", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  await conversation(page, "en");
  const gone = () => page.locator(`${ROW} [data-gone]`).count();
  // Every painted frame until the row has kept its width for 20 of them, once it has another than at
  // first; ready once the first is read. An IntersectionObserver says what stood in the frame. A
  // timer after it is too late: to ask the page there lays out the next width before the row has
  // fitted itself to it, a state that nobody sees.
  const watch = () =>
    page.evaluate((selector) => {
      const row = document.querySelector(selector);
      window.widths = [];
      window.cut = [];
      let still = 0;
      return new Promise((ready) => {
        const frame = () => {
          // In every frame, also while the last one's answer is still on its way.
          if (still < 20 || new Set(window.widths).size === 1) requestAnimationFrame(frame);
          const painted = new IntersectionObserver((entries) => {
            painted.disconnect();
            const at = (el) => entries.find(({ target }) => target === el).boundingClientRect;
            const { width, right } = at(row);
            still = width === window.widths.at(-1) ? still + 1 : 0;
            window.widths.push(width);
            const items = entries.filter((e) => e.target !== row && e.boundingClientRect.width > 1);
            const over = Math.max(...items.map((e) => e.boundingClientRect.right)) - right;
            // A row without a word in it would be cut nowhere.
            if (items.length === 0 || over > 0.5) window.cut.push([width, over]);
            ready();
          });
          for (const el of [row, ...row.children]) painted.observe(el);
        };
        requestAnimationFrame(frame);
      });
    }, ROW);
  const seen = async () => {
    await expect
      .poll(() => page.evaluate(() => new Set(window.widths).size > 1), "the row was narrowed")
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(() => window.widths.length > 20 && new Set(window.widths.slice(-20)).size),
      )
      .toBe(1);
    return page.evaluate(() => window.cut);
  };

  // How much has room at first is a matter of the system's font.
  const before = await gone();
  const toggle = page.getByTestId("dock-toggle-right").filter({ visible: true });
  await watch();
  await toggle.click();
  expect(await seen()).toEqual([]);

  // Without the panel, or the row has given way already and the window takes nothing more from it.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await page.setViewportSize({ width: 1600, height: 800 });
  await expect(page.locator(ROW)).toContainText(MACHINE);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(await gone(), "the row has its room again").toBe(before);
  await watch();
  await page.setViewportSize({ width: 700, height: 800 });
  expect(await seen()).toEqual([]);
  expect(await gone(), "more gave way").toBeGreaterThan(before);
});
