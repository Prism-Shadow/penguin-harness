/**
 * The message box in a conversation follows what is in it, and the transcript over it keeps its
 * place. Heights are read on every painted frame, behind the app's own observers.
 *
 * - A picture staged beside a file: the box takes its new height once, however long the picture
 *   is being made ready.
 * - Text put in place of selected text: the transcript stays at its end. (A browser takes the
 *   selection out and lays the page out before it puts the new text in.)
 * - Expanded by its button: one movement up and one back down, the transcript under it unmoved and
 *   out of reach. The caret, undo and the staged files go through it. Escape folds it back, after
 *   an open list; so do sending and a search of the conversation. A reload keeps the text.
 * - A list opened with the mouse gives the keyboard back to the text, however it is closed; one
 *   opened with the keyboard gives it back to its button.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** A picture wide enough to be made smaller off the page before it is shown. */
const picture = (page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2400, 1350);
    const pen = canvas.getContext("2d");
    for (let x = 0; x < 2400; x += 40) {
      pen.fillStyle = `hsl(${x / 7} 60% 60%)`;
      pen.fillRect(x, 0, 40, 1350);
    }
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
    return Array.from(bytes);
  });

test.use({ viewport: { width: 1080, height: 720 } });

async function conversation(page) {
  await provisionAndLogin(page.request, "boxuser", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text: "Some words to read here.\n".repeat(60) }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  await expect
    .poll(async () => (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status)
    .toBe("idle");
  await page.goto(`${BASE}/chat/${id}`);
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await expect(text).toBeVisible();
  await expect.poll(() => fromEnd(page)).toBeLessThan(2);
  return text;
}

/** How far the transcript stands off its end (px). */
const fromEnd = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("[data-pane] [data-find-region=conversation]");
    const scroller = [el, ...el.querySelectorAll("*")].find(
      (n) => n.scrollHeight > n.clientHeight + 100 && getComputedStyle(n).overflowY !== "visible",
    );
    return scroller ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : Infinity;
  });

/** The box's height on every painted frame until `stop`, each value once. */
async function heights(page, act) {
  await page.evaluate(() => {
    const box = document.querySelector("[data-pane] .pk-prompt-input-group");
    const seen = (window.__heights = []);
    const tick = () => {
      if (window.__heights !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        if (seen.at(-1) !== box.offsetHeight) seen.push(box.offsetHeight);
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  return page.evaluate(() => {
    const seen = window.__heights;
    window.__heights = null;
    return seen;
  });
}

test("a staged picture changes the box's height once", async ({ page }) => {
  await conversation(page);
  const buffer = Buffer.from(await picture(page));
  const seen = await heights(page, async () => {
    await page.locator("[data-pane] input[type=file]").first().setInputFiles([{ name: "a.png", mimeType: "image/png", buffer }]);
    await expect(page.locator('[data-pane] [data-slot="attachment-media"] img')).toBeVisible();
    await page.waitForTimeout(500);
  });
  expect(seen).toHaveLength(2);
  expect(await fromEnd(page)).toBeLessThan(2);
});

test("text put in place of a selection leaves the transcript at its end", async ({ page }) => {
  const text = await conversation(page);
  const long = "A question long enough that it does not fit the one line of a box this wide, not even nearly so";
  for (const [first, then] of [
    [long, "one\ntwo\nthree\nfour"],
    ["one\ntwo\nthree\nfour\nfive", "one"],
    ["one\ntwo\nthree", "four\nfive\nsix\nseven"],
  ]) {
    await text.fill(first);
    await expect.poll(() => fromEnd(page)).toBeLessThan(2);
    await text.selectText();
    await page.keyboard.insertText(then);
    await expect(text).toHaveValue(then);
    await page.waitForTimeout(400);
    expect(await fromEnd(page), `"${then}" over "${first}"`).toBeLessThan(2);
  }
});

test("after a list opened with the mouse, what is typed goes into the message", async ({ page }) => {
  const text = await conversation(page);
  const name = page.locator('[data-pane] [data-slot="prompt-input-details"] button').filter({ hasText: "claude-4-8" });
  const list = page.locator('[data-slot="model-selector-content"]');
  const ways = {
    "a row pressed": () => list.locator('[data-slot="model-selector-item"]').first().click(),
    "Enter on a row": () => page.keyboard.press("Enter"),
    Escape: () => page.keyboard.press("Escape"),
    "the name pressed again": () => name.click(),
  };
  for (const [way, close] of Object.entries(ways)) {
    await name.click();
    await expect(list, way).toBeVisible();
    await page.waitForTimeout(300);
    await close();
    await expect(list, way).toBeHidden();
    await expect(text, way).toBeFocused();
  }
  await page.keyboard.type("on");
  await expect(text).toHaveValue("on");

  await name.focus();
  await page.keyboard.press("Enter");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(name).toBeFocused();
});

/** Every painted frame while `act` runs: the box's drawn top edge, the text's, the transcript's rows. */
async function frames(page, act) {
  await page.evaluate(() => {
    const form = document.querySelector("[data-pane] .pk-prompt-input");
    const box = form.querySelector(".pk-prompt-input-group");
    const text = form.querySelector("textarea");
    const surface = form.querySelector(".pk-prompt-input-surface");
    const row = document.querySelector("[data-pane] [data-stream-block]");
    const down = (el, pseudo) => parseFloat(getComputedStyle(el, pseudo).translate.split(" ")[1] ?? 0) || 0;
    const seen = (window.__frames = []);
    const tick = () => {
      if (window.__frames !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        const frame = {
          top: Math.round(box.getBoundingClientRect().top + (form.hasAttribute("data-moving") ? down(surface, "::before") : 0)),
          foot: Math.round(box.getBoundingClientRect().bottom),
          text: Math.round(text.getBoundingClientRect().top),
          row: Math.round(row.getBoundingClientRect().top),
        };
        if (JSON.stringify(frame) !== JSON.stringify(seen.at(-1))) seen.push(frame);
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const seen = window.__frames;
    window.__frames = null;
    return seen;
  });
}

/** One way only, and its end reached once. */
function oneMovement(values, up) {
  const wrong = values.filter((v, i) => i > 0 && (up ? v > values[i - 1] + 1 : v < values[i - 1] - 1));
  expect(wrong, values.join(" ")).toEqual([]);
}

test("the expanded box: one movement each way, nothing under it moves, nothing typed is lost", async ({ page }) => {
  test.setTimeout(180_000);
  const text = await conversation(page);
  const form = page.locator("[data-pane] .pk-prompt-input");
  const expand = page.locator('[data-pane] [data-slot="prompt-input-expand"]');
  const caret = () => text.evaluate((el) => [el.selectionStart, el.selectionEnd, document.activeElement === el]);
  await page.locator("[data-pane] input[type=file]").last().setInputFiles([{ name: "s1.log", mimeType: "text/plain", buffer: Buffer.alloc(900, "x") }]);
  await text.fill("one two three");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");

  const grown = await frames(page, () => expand.click());
  await expect(form).toHaveAttribute("data-expanded", "");
  expect(await caret()).toEqual([1, 1, true]);
  oneMovement(grown.map((f) => f.top), true);
  oneMovement(grown.map((f) => f.text), true);
  expect(new Set(grown.map((f) => f.foot)).size, "the box's foot stays").toBe(1);
  expect(new Set(grown.map((f) => f.row)).size, "the transcript stays").toBe(1);
  const room = await page.locator("[data-pane] [data-prompt-input-room]").boundingBox();
  const box = await page.locator("[data-pane] .pk-prompt-input-group").boundingBox();
  expect(box.height).toBeGreaterThan(room.height * 0.85);

  // Nothing under the box takes focus; what is around it does.
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    const lost = await page.evaluate(() => {
      const at = document.activeElement;
      const room = document.querySelector("[data-pane] [data-prompt-input-room]");
      return room.contains(at) && !at.closest('[data-slot="prompt-input-dock"]') ? at.outerHTML.slice(0, 120) : null;
    });
    expect(lost).toBeNull();
  }
  await text.focus();

  // A "/" list opens under the text, which stays; Escape closes the list first, then the box.
  await page.keyboard.press("End");
  const before = await text.evaluate((el) => el.getBoundingClientRect().top);
  await page.keyboard.type(" /");
  await expect(page.locator('[data-pane] [data-slot="command"]')).toBeVisible();
  expect(await text.evaluate((el) => el.getBoundingClientRect().top)).toBe(before);
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-pane] [data-slot="command"]')).toBeHidden();
  await expect(form).toHaveAttribute("data-expanded", "");
  const shrunk = await frames(page, () => page.keyboard.press("Escape"));
  await expect(form).not.toHaveAttribute("data-expanded", "");
  oneMovement(shrunk.map((f) => f.top), false);
  expect(new Set(shrunk.map((f) => f.foot)).size, "the box's foot stays").toBe(1);
  expect(new Set(shrunk.map((f) => f.row)).size, "the transcript stays").toBe(1);
  await expect(text).toHaveValue("one two three /");
  await expect(page.getByText("s1.log")).toBeVisible();
  expect((await caret())[2]).toBe(true);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).not.toHaveValue("one two three /");

  // A search of the conversation folds it back.
  await expand.click();
  await expect(form).toHaveAttribute("data-expanded", "");
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("words");
  await expect(form).not.toHaveAttribute("data-expanded", "");
  await page.keyboard.press("Escape");

  // A reload keeps the text, and sending from the expanded box folds it back.
  await text.fill("Three things:\n1. one\n2. two\n3. three");
  await expand.click();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(text).toHaveValue("Three things:\n1. one\n2. two\n3. three");
  await expand.click();
  await expect(form).toHaveAttribute("data-expanded", "");
  await text.focus();
  await page.keyboard.press("Enter");
  await expect(form).not.toHaveAttribute("data-expanded", "");
  await expect(text).toHaveValue("");
});
