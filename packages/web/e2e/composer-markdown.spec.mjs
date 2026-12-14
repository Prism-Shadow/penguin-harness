import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

/**
 * The composer sends exactly what was typed (design 06, 「输入框的 Markdown 高亮」): typed at the
 * keyboard, pasted, or composed through an IME, the message that lands in the conversation is the
 * draft character for character, while the Markdown in it is highlighted over the text body.
 */

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

/** Drafts a Markdown round trip would rewrite; lines are joined with Shift+Enter. */
const DRAFTS = [
  ["* not a list item", "2*3*4 and def f(*args, **kwargs)"],
  ["copy C:\\temp\\*.txt", "x \\* y"],
  ["3. foo", "5. bar", "+ a", "* b"],
  ["# comment in a shell snippet", "> quoted", "- **bold** item and `code`"],
];

async function openSession(page, user, prefs = null) {
  await provisionAndLogin(page.request, user, "password123");
  if (prefs !== null) await setAccountPrefs(page.request, prefs);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects[0].projectId;
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(models.ok()).toBeTruthy();
  const { session } = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8" },
    })
  ).json();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  const field = page.locator('[data-slot="composer"] textarea').first();
  await field.waitFor();
  return field;
}

/** The newest user bubble's text, as the transcript shows it. */
const lastUserBubble = (page) => page.locator(".bg-accent-tint p").last();

async function sendAndCheck(page, field, draft) {
  await expect(field).toHaveValue(draft);
  await expect(page.locator('[data-slot="composer-highlight"]')).toHaveText(draft, {
    useInnerText: false,
  });
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect.poll(() => lastUserBubble(page).textContent()).toBe(draft);
  // The reply ends before the next draft, which would otherwise go out as a steer.
  await expect(page.getByRole("button", { name: "停止" })).toHaveCount(0);
}

test("typed drafts are sent character for character", async ({ page }) => {
  const field = await openSession(page, "composerverbatim");
  for (const lines of DRAFTS) {
    await field.click();
    for (const [i, line] of lines.entries()) {
      if (i > 0) await field.press("Shift+Enter");
      await page.keyboard.type(line);
    }
    await sendAndCheck(page, field, lines.join("\n"));
  }
});

test("a paste inserts only the pasted text and is sent as it stands", async ({ page }) => {
  const field = await openSession(page, "composerpaste");
  await field.click();
  await page.keyboard.type("keep *this* as typed: ");
  await page.evaluate(() => navigator.clipboard.writeText("x \\* y\n3. foo\n5. bar"));
  await field.press("ControlOrMeta+V");
  await sendAndCheck(page, field, "keep *this* as typed: x \\* y\n3. foo\n5. bar");
});

/**
 * Where the character at `offset` stands, read off the highlight's copy of the text: the text
 * body's own glyphs are transparent, and its text is the draft character for character.
 */
async function charBox(page, offset) {
  return page.evaluate((offset) => {
    const layer = document.querySelector('[data-slot="composer-highlight"]');
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    let left = offset;
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (left < node.length) {
        const range = document.createRange();
        range.setStart(node, left);
        range.setEnd(node, left + 1);
        const { left: x, top, bottom } = range.getBoundingClientRect();
        return { x, top, bottom };
      }
      left -= node.length;
    }
    return null;
  }, offset);
}

/**
 * Whether the caret is drawn at `box`, between blank characters, so nothing else there has ink:
 * a strip a few pixels either side of it, shot over more than one blink period, shows a stroke
 * in at least one shot.
 */
async function caretShowsAt(page, box) {
  const clip = { x: box.x - 3, y: box.top + 2, width: 6, height: box.bottom - box.top - 4 };
  for (let shot = 0; shot < 8; shot++) {
    const png = await page.screenshot({ clip, caret: "initial" });
    const src = `data:image/png;base64,${png.toString("base64")}`;
    const contrast = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      let low = 255;
      let high = 0;
      for (let i = 0; i < data.length; i += 4) {
        const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        low = Math.min(low, luma);
        high = Math.max(high, luma);
      }
      return high - low;
    }, src);
    if (contrast > 60) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

test("the caret stays visible inside inline code and a code block", async ({ page }) => {
  const field = await openSession(page, "composercaret");
  const draft = "run `npm      test` now\n```\nab      cd\n```";
  await field.fill(draft);
  for (const offset of [draft.indexOf("npm") + 6, draft.indexOf("ab") + 5]) {
    await field.evaluate((el, at) => {
      el.focus();
      el.setSelectionRange(at, at);
    }, offset);
    const box = await charBox(page, offset);
    expect(await caretShowsAt(page, box)).toBe(true);
  }
});

test("the highlight wraps and scrolls exactly as the text body does", async ({ page }) => {
  const field = await openSession(page, "composeralign");
  const lines = [];
  for (let i = 0; i < 24; i++) {
    lines.push(
      i % 2 === 0
        ? `第 ${i} 行：把 **Markdown** 高亮层与输入框逐字对齐，混排 \`code\` 与中文标点，再长一点让它折行。`
        : `Line ${i}: a long English sentence with *emphasis*, https://example.test/path_(x) and more words to wrap.`,
    );
    // Blank lines and a fenced block, whose lines the layer draws as blocks of their own.
    if (i % 6 === 5) {
      const code = `  const wrapped = "${"a long string ".repeat(6)}";`;
      lines.push("", "```", code, "```", "");
    }
  }
  // A draft ending in a line break opens one more line in the text body.
  const draft = `${lines.join("\n")}\n`;
  await field.fill(draft);
  const body = field.locator("..");
  for (const width of [480, 480.3, 480.5, 480.7, 517.25, 517.75]) {
    await body.evaluate((el, w) => {
      el.style.width = `${w}px`;
    }, width);
    await field.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    // The scroll event reaches the page in the next frame.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
    const geometry = await field.evaluate((el) => {
      const page = el.parentElement.querySelector('[data-slot="composer-highlight"] > div');
      const box = el.getBoundingClientRect();
      const lastLine = page.lastElementChild.getBoundingClientRect();
      return {
        textHeight: el.scrollHeight,
        layerHeight: page.offsetHeight,
        boxBottom: box.bottom - parseFloat(getComputedStyle(el).paddingBottom),
        layerBottom: lastLine.bottom,
      };
    });
    // Every line breaks where the text body breaks it, so the two are the same height…
    expect(geometry.layerHeight, `at ${width}px`).toBe(geometry.textHeight);
    // …and, scrolled to the end, the layer's last line sits where the text body's does.
    expect(Math.abs(geometry.layerBottom - geometry.boxBottom), `at ${width}px`).toBeLessThan(1);
  }
});

/**
 * Console's and Doodle's bundled faces have no italic of their own, so the browser slants them at
 * their upright widths and emphasis may slant. Letters those faces lack (Greek, Cyrillic) fall
 * back to a system face, and on Linux that face often ships a true italic; they must not keep a
 * whole theme upright.
 */
test("emphasis slants in a bundled face that has no italic of its own", async ({ page }) => {
  for (const themeId of ["geek", "doodle"]) {
    const field = await openSession(page, "composerslant", { themeId });
    await expect(page.locator("html")).toHaveAttribute("data-theme", themeId);
    await field.fill("say *this* softly");
    const emphasis = page.locator('[data-slot="composer-highlight"] [data-mark="emphasis"]');
    await expect
      .poll(() => emphasis.evaluate((el) => getComputedStyle(el).fontStyle), { message: themeId })
      .toBe("italic");
  }
});

test("an IME composition commits into the draft without sending it", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "IME composition is driven through the Chrome protocol");
  const field = await openSession(page, "composerime");
  await field.click();
  await page.keyboard.type("**粗体** ");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "zhong", selectionStart: 5, selectionEnd: 5 });
  await expect(page.locator('[data-slot="composer-highlight"]')).toBeHidden();
  await cdp.send("Input.imeSetComposition", { text: "中文", selectionStart: 2, selectionEnd: 2 });
  await cdp.send("Input.insertText", { text: "中文" });
  await expect(page.locator('[data-slot="composer-highlight"]')).toBeVisible();
  await sendAndCheck(page, field, "**粗体** 中文");
});
