/**
 * How the Settings pages look, measured on the page itself.
 *
 * Each test is a fault a review found in our own picture, stated as what a page must hold: at the
 * widths, text sizes, languages and themes where it showed. They measure rendered boxes, so a rule
 * that stops applying (a class renamed, a layer reordered) fails here and not in someone's window.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const BASE = process.env.BASE_URL;
const THEMES = ["modern", "geek", "github", "doodle"];
/** The settings on the page, without the navigation beside it. */
const PAGE = "[data-settings-page]";

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
});

/** Opens one Settings page with these preferences, at this width. */
async function open(page, path, { width = 1440, height = 1000, ...prefs } = {}) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setAccountPrefs(page.request, {
    lang: "zh",
    themeId: "modern",
    themeMode: "light",
    textSize: "m",
    ...prefs,
  });
  await page.goto(`${BASE}/settings/${path}`);
  await expect(page.locator(`${PAGE} h1`).first()).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

/** Page functions the measurements below share, on `window.look`. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    /** The lines an element's text is drawn on: the union box of the glyphs on each. */
    const lines = (el) => {
      const range = document.createRange();
      const rows = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if (node.textContent.trim() === "" || node.parentElement.closest(".sr-only")) continue;
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
          if (r.width === 0) continue;
          const row = rows.find((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2);
          if (row === undefined) {
            rows.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
          } else {
            row.left = Math.min(row.left, r.left);
            row.right = Math.max(row.right, r.right);
            row.top = Math.min(row.top, r.top);
            row.bottom = Math.max(row.bottom, r.bottom);
          }
        }
      }
      return rows;
    };
    /** An element's box, as plain numbers. */
    const box = (el) => {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    /** A computed colour as linear [r, g, b, a], drawn once so any colour space reads the same. */
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const paint = (color, under) => {
      pen.clearRect(0, 0, 1, 1);
      if (under !== undefined) {
        pen.fillStyle = under;
        pen.fillRect(0, 0, 1, 1);
      }
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    };
    const luminance = (rgb) => {
      const [r, g, b] = rgb.match(/\d+/g).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** WCAG contrast of two opaque colours. */
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    window.look = { lines, box, paint, luminance, contrast };
  });
});

for (const { width, textSize, themeId } of [
  { width: 1920, textSize: "m", themeId: "modern" },
  { width: 1024, textSize: "m", themeId: "modern" },
  { width: 1440, textSize: "xl", themeId: "modern" },
  { width: 320, textSize: "m", themeId: "modern" },
  { width: 1440, textSize: "m", themeId: "geek" },
  { width: 1440, textSize: "m", themeId: "github" },
  { width: 1440, textSize: "m", themeId: "doodle" },
]) {
  test(`About: every button keeps its label on one line (${width}, ${textSize}, ${themeId})`, async ({
    page,
  }) => {
    for (const lang of ["zh", "en"]) {
      await open(page, "about", { width, textSize, themeId, lang });
      const broken = await page
        .locator(`${PAGE} button`)
        .evaluateAll((buttons) =>
          buttons
            .map((b) => ({ text: b.textContent.trim(), lines: window.look.lines(b).length }))
            .filter((b) => b.lines > 1),
        );
      expect(broken, lang).toEqual([]);
    }
  });
}

for (const themeId of THEMES) {
  test(`${themeId}, dark: a switch that is on is the stronger of the two`, async ({ page }) => {
    await open(page, "general", { themeId, themeMode: "dark" });
    const read = () =>
      page
        .locator(`${PAGE} [role=switch]`)
        .first()
        .evaluate((el) => {
          const { paint, contrast, luminance } = window.look;
          // The planes a switch sits on: the card, the page, a menu or a dialog.
          const root = getComputedStyle(document.documentElement);
          const planes = ["--card", "--background", "--popover"].map((name) =>
            paint(root.getPropertyValue(name)),
          );
          const track = getComputedStyle(el);
          const thumb = getComputedStyle(el.querySelector("[data-slot=switch-thumb]"));
          return planes.map((plane) => {
            const fill = paint(track.backgroundColor, plane);
            const edge = paint(track.borderTopColor, fill);
            const knob = paint(thumb.backgroundColor, fill);
            return {
              fill: contrast(fill, plane),
              edge: contrast(edge, plane),
              knob: contrast(knob, fill),
              knobDarker: luminance(knob) < luminance(fill),
            };
          });
        });
    const el = page.locator(`${PAGE} [role=switch]`).first();
    const seen = {};
    for (let i = 0; i < 2; i += 1) {
      const on = (await el.getAttribute("aria-checked")) === "true";
      seen[on ? "on" : "off"] = await read();
      await el.click();
      await expect(el).toHaveAttribute("aria-checked", String(!on));
      await page.waitForTimeout(500);
    }
    seen.on.forEach((on, i) => {
      const off = seen.off[i];
      // On: a light track that stands far off its plane, a dark knob on it.
      expect(on.fill).toBeGreaterThan(7);
      expect(on.knobDarker).toBe(true);
      expect(on.knob).toBeGreaterThan(7);
      // Off: still a control one can see, but quieter than on by half at least.
      expect(off.edge).toBeGreaterThanOrEqual(3);
      expect(off.edge).toBeLessThan(on.fill / 2);
      expect(off.fill).toBeLessThan(2);
      expect(off.knob).toBeGreaterThanOrEqual(3);
    });
  });
}

for (const width of [1440, 1024, 390, 320]) {
  for (const textSize of ["m", "xl"]) {
    test(`Appearance: a choice of short words is whole at ${width}, ${textSize}`, async ({
      page,
    }) => {
      for (const lang of ["zh", "en"]) {
        await open(page, "appearance", { width, textSize, lang });
        const groups = await page.locator(`${PAGE} [data-slot=segmented]`).evaluateAll((all) =>
          all.map((well) => {
            const { box, lines } = window.look;
            const row = well.closest("[data-slot=item]");
            const card = getComputedStyle(row);
            const at = box(well);
            const label = box(row.querySelector("[data-slot=item-content]"));
            const edge = box(row).right - parseFloat(card.paddingRight);
            const items = [...well.querySelectorAll("[data-slot=segmented-item]")];
            return {
              name: row.querySelector("[data-slot=item-title]").textContent,
              // Words broken over two lines, or drawn past their own option or past the well.
              broken: items.filter((i) => lines(i).length !== 1).map((i) => i.textContent),
              cut: items
                .filter((i) => {
                  const [b, [text]] = [box(i), lines(i)];
                  return (
                    text.left < b.left ||
                    text.right > b.right ||
                    b.left < at.left ||
                    b.right > at.right + 0.5
                  );
                })
                .map((i) => i.textContent),
              // Under its label the control is as wide as the label's column; beside it, it ends
              // on the card's edge.
              under: at.top >= label.bottom,
              start: at.left - label.left,
              end: at.right - edge,
              labelWidth: label.width,
              rows: new Set(items.map((i) => Math.round(box(i).top))).size,
              // Rows of options are even: the same width each.
              widths:
                Math.max(...items.map((i) => box(i).width)) -
                Math.min(...items.map((i) => box(i).width)),
            };
          }),
        );
        expect(groups.length).toBeGreaterThanOrEqual(4);
        for (const g of groups) {
          const where = `${lang} ${g.name}`;
          expect(g.broken, where).toEqual([]);
          expect(g.cut, where).toEqual([]);
          expect(Math.abs(g.end), where).toBeLessThan(1);
          if (g.under) expect(Math.abs(g.start), where).toBeLessThan(1);
          else expect(g.labelWidth, where).toBeGreaterThan(150);
          if (g.rows > 1) expect(g.widths, where).toBeLessThan(1);
        }
        const sideways = await page.evaluate(
          () => document.scrollingElement.scrollWidth - innerWidth,
        );
        expect(sideways).toBeLessThanOrEqual(0);
      }
    });
  }
}

test("a choice that wrapped goes back to one row when the room is there again", async ({
  page,
}) => {
  await open(page, "appearance", { width: 1440, textSize: "xl" });
  const rows = () =>
    page
      .locator(`${PAGE} [data-slot=segmented]`)
      .evaluateAll((all) =>
        all.map(
          (w) =>
            new Set(
              [...w.querySelectorAll("[data-slot=segmented-item]")].map((i) =>
                Math.round(i.getBoundingClientRect().top),
              ),
            ).size,
        ),
      );
  expect(Math.max(...(await rows()))).toBe(1);
  await page.setViewportSize({ width: 320, height: 1000 });
  await expect.poll(async () => Math.max(...(await rows()))).toBeGreaterThan(1);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect.poll(async () => Math.max(...(await rows()))).toBe(1);
});

for (const width of [1440, 390, 320]) {
  test(`About: the update row reads like every other row, and nothing is cut (${width})`, async ({
    page,
  }) => {
    for (const lang of ["zh", "en"]) {
      await open(page, "about", { width, lang });
      const at = await page.locator(PAGE).evaluate((root) => {
        const { box, lines } = window.look;
        const part = (row, slot) => row.querySelector(`[data-slot=${slot}]`);
        const update = root.querySelector("[data-settings-anchor=updates] [data-slot=item]");
        const link = root.querySelector("[data-settings-anchor=links] [data-slot=item]");
        const media = box(part(update, "item-media"));
        const text = box(part(update, "item-content"));
        const button = part(update, "item-actions")?.querySelector("button");
        return {
          // The text beside the icon, on the line the names of the other rows start at.
          start: text.left - box(part(link, "item-content")).left,
          beside: text.top < media.bottom && text.left > media.right,
          // The button under the text starts with it; beside it, it ends the row.
          button:
            button === null || button === undefined
              ? 0
              : box(button).top >= text.bottom
                ? box(button).left - text.left
                : box(button).right -
                  (box(update).right - parseFloat(getComputedStyle(update).paddingRight)),
          cut: [...root.querySelectorAll("[data-slot=item-title], [data-slot=item-title] *")]
            .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
            .map((el) => el.textContent),
          titles: lines(part(link, "item-title")).length,
        };
      });
      expect(Math.abs(at.start), lang).toBeLessThan(1);
      expect(at.beside, lang).toBe(true);
      expect(Math.abs(at.button), lang).toBeLessThan(1);
      expect(at.cut, lang).toEqual([]);
    }
  });
}

test("About: its sections stand as far apart as on every other page", async ({ page }) => {
  const gap = () =>
    page.locator(PAGE).evaluate((root) => {
      const [first, second] = [...root.querySelectorAll("[data-slot=inset-group]")].slice(-2);
      return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom;
    });
  await open(page, "appearance");
  const usual = await gap();
  await open(page, "about");
  expect(Math.abs((await gap()) - usual)).toBeLessThan(1);
});

for (const { width, ...prefs } of [
  { width: 390 },
  { width: 320 },
  { width: 320, textSize: "xl", themeId: "doodle", themeMode: "dark" },
]) {
  test(`Plugin sources: a mirror's name is whole (${width}, ${prefs.textSize ?? "m"})`, async ({
    page,
  }) => {
    for (const lang of ["zh", "en"]) {
      await open(page, "plugins/sources", { width, lang, ...prefs });
      const names = page.locator(`${PAGE} [data-slot=select-value]`);
      await expect(names.first()).toBeVisible();
      const cut = await names.evaluateAll((all) =>
        all
          .filter((el) => {
            // The empty half of a full-width bracket may hang over the end; an ellipsis may not.
            const { fontSize, textOverflow } = getComputedStyle(el);
            const over = el.scrollWidth - el.clientWidth;
            return over > (textOverflow === "clip" ? parseFloat(fontSize) / 2 : 1);
          })
          .map((el) => el.textContent),
      );
      expect(cut, lang).toEqual([]);
    }
  });
}

test("Archived chats: both filters show their whole choice on a phone", async ({ page }) => {
  for (const [width, textSize] of [
    [390, "xl"],
    [320, "xl"],
    [320, "m"],
  ]) {
    await open(page, "conversations/archived", { width, textSize, themeId: "doodle", lang: "en" });
    const filters = await page.locator(`${PAGE} [data-slot=select-value]`).evaluateAll((all) =>
      all.map((el) => ({
        cut: el.scrollWidth > el.clientWidth,
        top: window.look.box(el).top,
      })),
    );
    expect(filters.map((f) => f.cut)).toEqual([false, false]);
    // Where both fit, they share one line.
    if (textSize === "m") expect(filters[0].top).toBe(filters[1].top);
  }
});

test("an address in a row's description is whole on a narrow phone", async ({ page }) => {
  await open(page, "network", { width: 320, textSize: "xl", themeId: "doodle" });
  const cut = await page
    .locator(`${PAGE} [data-slot=item-description]`)
    .evaluateAll((all) =>
      all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent),
    );
  expect(cut).toEqual([]);
});

test("Plugin sources: a mirror's buttons stay together at any width", async ({ page }) => {
  await open(page, "plugins/sources", { width: 320 });
  const up = page.locator(`${PAGE} button`).filter({ has: page.locator("svg.lucide-chevron-up") });
  await expect(up.first()).toBeVisible();
  for (let width = 320; width <= 720; width += 40) {
    await page.setViewportSize({ width, height: 1000 });
    await page.waitForTimeout(100);
    const lines = await up.evaluateAll((all) =>
      all.map((button) => {
        const row = button.closest("fieldset [class*=flex-wrap]");
        const tops = [...row.querySelectorAll("button:not([data-slot=select-trigger])")].map((b) =>
          Math.round(window.look.box(b).top),
        );
        return new Set(tops).size;
      }),
    );
    expect(lines, `${width}`).toEqual(lines.map(() => 1));
  }
});

test("Theme packs: the same rows as every other card, named for a person", async ({ page }) => {
  for (const [lang, width] of [
    ["zh", 1440],
    ["en", 1440],
    ["zh", 320],
  ]) {
    await open(page, "appearance", { lang, width });
    await expect(page.locator(`${PAGE} [data-pack-id]`).first()).toBeVisible();
    const seen = await page.locator(PAGE).evaluate((root) => {
      const { box } = window.look;
      const card = root.querySelector("[data-settings-anchor=theme-packs]");
      const usual = root.querySelector("[data-settings-anchor=color-mode]");
      const name = (row) => box(row.querySelector("[data-slot=item-title]")).left;
      const rows = [...card.querySelectorAll("[data-slot=item]")];
      const packs = rows.filter((r) => r.querySelector("[data-pack-id]") !== null);
      const last = rows.at(-1);
      return {
        names: rows.map((r) => name(r) - name(usual)),
        // The colours are centred on the row, as an icon tile is.
        off: packs.map((r) => {
          const [m, t] = [box(r.querySelector("[data-slot=item-media]")), box(r)];
          return (m.top + m.bottom - t.top - t.bottom) / 2;
        }),
        ids: packs
          .filter((r) => {
            const id = r.querySelector("[data-pack-id]").dataset.packId;
            return new RegExp(`\\b${id}\\b`).test(r.textContent);
          })
          .map((r) => r.textContent),
        label: last.querySelector("[data-slot=item-title]").textContent.trim(),
        button: last.querySelector("button").textContent.trim(),
      };
    });
    expect(Math.max(...seen.names.map(Math.abs)), `${lang} ${width}`).toBeLessThan(1);
    expect(Math.max(...seen.off.map(Math.abs)), `${lang} ${width}`).toBeLessThan(1);
    expect(seen.ids).toEqual([]);
    expect(seen.label).not.toBe(seen.button);
  }
});

test("Account: the picture is a circle on the card, its buttons the size of the others", async ({
  page,
}) => {
  await open(page, "account");
  const seen = await page.locator(PAGE).evaluate((root) => {
    const { box } = window.look;
    const row = root.querySelector("[data-settings-anchor=avatar]");
    const media = getComputedStyle(row.querySelector("[data-slot=item-media]"));
    const input = root.querySelector("#account-nickname");
    return {
      tile: media.backgroundColor,
      heights: [
        ...root.querySelectorAll("[data-slot=inset-group] [data-slot=item-actions] button"),
      ].map((b) => box(b).height),
      typed: getComputedStyle(input).textAlign,
    };
  });
  expect(seen.tile).toBe("rgba(0, 0, 0, 0)");
  expect(seen.heights.length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...seen.heights) - Math.min(...seen.heights)).toBeLessThan(1);
  // Typed text starts where every other field's does.
  expect(["start", "left"]).toContain(seen.typed);
});

test("a select ends where the switches and buttons beside it end, and starts with the text over it", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await open(page, "appearance", { width });
    const rows = await page
      .locator(`${PAGE} [data-slot=select-trigger][data-variant=plain]`)
      .evaluateAll((all) =>
        all.map((trigger) => {
          const { box, lines } = window.look;
          const row = trigger.closest("[data-slot=item]");
          const arrows = [...trigger.querySelectorAll("svg path")].map((p) => box(p).right);
          return {
            end:
              Math.max(...arrows) -
              (box(row).right - parseFloat(getComputedStyle(row).paddingRight)),
            under: box(trigger).top >= box(row.querySelector("[data-slot=item-content]")).bottom,
            start:
              lines(trigger.querySelector("[data-slot=select-value]"))[0].left -
              lines(row.querySelector("[data-slot=item-title]"))[0].left,
          };
        }),
      );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      if (row.under) expect(Math.abs(row.start), `${width} start`).toBeLessThan(1.5);
      else expect(Math.abs(row.end), `${width} end`).toBeLessThan(1.5);
    }
  }
});

test("on a phone a switch stays beside its text, on the card's end line", async ({ page }) => {
  for (const [path, width, textSize] of [
    ["general", 390, "m"],
    ["general", 390, "xl"],
    ["network", 320, "m"],
  ]) {
    await open(page, path, { width, textSize });
    const rows = await page.locator(`${PAGE} [role=switch]`).evaluateAll((all) =>
      all.map((toggle) => {
        const { box } = window.look;
        const row = toggle.closest("[data-slot=item]");
        const text = box(row.querySelector("[data-slot=item-content]"));
        return {
          beside: box(toggle).left >= text.right && box(toggle).top >= text.top,
          end: box(toggle).right - box(row).right + parseFloat(getComputedStyle(row).paddingRight),
        };
      }),
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(row.beside, `${path} ${width} ${textSize}`).toBe(true);
      expect(Math.abs(row.end), `${path} ${width} ${textSize}`).toBeLessThan(1);
    }
  }
});

test("on a phone a field under its label takes the row, so its placeholder is whole", async ({
  page,
}) => {
  for (const [path, width] of [
    ["account", 460],
    ["network", 460],
  ]) {
    await open(page, path, { width, lang: "en" });
    const field = await page
      .locator(`${PAGE} [data-slot=item] input:not([aria-hidden])[placeholder]`)
      .first()
      .evaluate((input) => {
        const { box } = window.look;
        const row = input.closest("[data-slot=item]");
        const text = box(row.querySelector("[data-slot=item-content]"));
        const end = box(row).right - parseFloat(getComputedStyle(row).paddingRight);
        return { start: box(input).left - text.left, end: end - box(input).right };
      });
    expect(Math.abs(field.start), path).toBeLessThan(1);
    expect(Math.abs(field.end), path).toBeLessThan(1);
  }
});

for (const width of [1440, 1024, 390]) {
  for (const textSize of ["m", "xl"]) {
    test(`Shortcuts: every row of a card is one height (${width}, ${textSize})`, async ({
      page,
    }) => {
      await open(page, "keyboard", { width, textSize });
      const cards = await page.locator(`${PAGE} [data-slot=inset-group]`).evaluateAll((all) =>
        all.map((card) => ({
          heights: [...card.querySelectorAll("[data-slot=item]")].map(
            (row) => row.getBoundingClientRect().height,
          ),
          wraps: [...card.querySelectorAll("[data-slot=item-description]")].some(
            (words) =>
              words.getBoundingClientRect().height >
              1.5 * parseFloat(getComputedStyle(words).lineHeight),
          ),
        })),
      );
      expect(cards.flatMap((card) => card.heights).length).toBeGreaterThan(10);
      for (const { heights } of cards)
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
      // Beside the sidebar at 1024 px the largest text has no room for the longest line of words:
      // its card is taller as a whole. Everywhere else past a phone every line is whole.
      if (width > 390 && !(width === 1024 && textSize === "xl"))
        expect(cards.some((card) => card.wraps)).toBe(false);
      // On a phone the keys take room from the text too. The cards whose words are whole agree.
      if (width > 390) {
        const rows = cards.filter((card) => !card.wraps).flatMap((card) => card.heights);
        expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(1);
      }
    });
  }
}

test("Shortcuts: where large text wraps one row further, its whole card follows", async ({
  page,
}) => {
  for (const width of [1024, 768, 390, 320]) {
    await open(page, "keyboard", { width, textSize: "xl", lang: "en" });
    const cards = await page.locator(`${PAGE} [data-slot=inset-group]`).evaluateAll((all) =>
      all.map((card) =>
        [...card.querySelectorAll("[data-slot=item]")].map((row) => {
          const { box } = window.look;
          const text = box(row.querySelector("[data-slot=item-content]"));
          const keys = box(row.querySelector("[data-slot=item-actions]"));
          return {
            height: box(row).height,
            beside: keys.top < text.bottom,
            gap: keys.top - text.bottom,
            end: box(row).bottom - keys.bottom,
          };
        }),
      ),
    );
    const spread = (values) => Math.max(...values) - Math.min(...values);
    // In a card under 20rem the keys stand under the words, and a row is as tall as what it says:
    // its keys follow its words, and the next row its keys, alike in every row.
    expect(new Set(cards.flat().map((row) => row.beside)), `${width}`).toEqual(
      new Set([width === 1024]),
    );
    for (const rows of cards) {
      if (width === 1024) {
        expect(spread(rows.map((row) => row.height)), `${width}`).toBeLessThan(1);
      } else {
        expect(spread(rows.map((row) => row.gap)), `${width}: keys under their words`).toBeLessThan(
          1,
        );
        expect(spread(rows.map((row) => row.end)), `${width}: the row's end`).toBeLessThan(1);
      }
    }
  }
});

test("an answer that never comes does not take the rest of the page with it", async ({ page }) => {
  let held = false;
  await page.routeWebSocket(/\/api\//, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => held || socket.send(message));
  });
  for (const [path, under] of [
    ["network", "上传限制"],
    ["users", "公司模式"],
  ]) {
    held = false;
    await open(page, "account");
    held = true;
    await page.evaluate((to) => {
      history.pushState(null, "", to);
      dispatchEvent(new PopStateEvent("popstate", { state: null }));
    }, `/settings/${path}`);
    const waiting = page.locator(`${PAGE} [data-slot=skeleton]`).first();
    await expect(waiting, path).toBeVisible();
    await expect(page.locator(PAGE).getByText(under, { exact: true }), path).toBeVisible();
  }
});

for (const [name, scrolled, reducedMotion] of [
  ["from the top", false, "reduce"],
  ["scrolled", true, "reduce"],
  // The sidebar takes a moment to reach its new width, and pushes the page along.
  ["while the page moves", true, "no-preference"],
]) {
  test(`choosing a text size leaves the pointer on the choice (${name})`, async ({ page }) => {
    await open(page, "appearance", { width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion });
    const choice = (name) =>
      page
        .locator(`${PAGE} [data-settings-anchor=text-size] [role=radio]`)
        .filter({ hasText: new RegExp(`^${name}$`) });
    if (scrolled) {
      await choice("中").evaluate((el) => el.scrollIntoView({ block: "center" }));
    }
    for (const name of ["特大", "特小", "大", "小", "中"]) {
      const box = await choice(name).boundingBox();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.click(x, y);
      await expect(choice(name)).toHaveAttribute("aria-checked", "true");
      await page.waitForTimeout(400);
      const under = await page.evaluate(
        ([px, py]) => document.elementFromPoint(px, py)?.closest("[role=radio]")?.textContent,
        [x, y],
      );
      expect(under, name).toBe(name);
      const now = await choice(name).boundingBox();
      expect(Math.abs(now.x + now.width / 2 - x), `${name}, sideways`).toBeLessThan(2);
      expect(Math.abs(now.y + now.height / 2 - y), `${name}, up or down`).toBeLessThan(2);
    }
  });
}

for (const width of [1920, 1440, 1024]) {
  test(`no description ends on a scrap of a line (${width})`, async ({ page }) => {
    test.slow(); // six pages
    const scraps = [];
    for (const path of ["appearance", "conversations", "general", "sandbox", "plugins", "users"]) {
      await open(page, path, { width });
      scraps.push(
        ...(await page.locator(`${PAGE} [data-slot=inset-group] p`).evaluateAll((all) =>
          all
            .map((p) => ({ text: p.textContent, lines: window.look.lines(p) }))
            .filter(({ lines }) => {
              if (lines.length < 2) return false;
              const widths = lines.map((l) => l.right - l.left);
              return widths.at(-1) < Math.max(...widths) / 3;
            })
            .map(({ text }) => text),
        )),
      );
    }
    expect(scraps).toEqual([]);
  });
}

test("a scrollbar that takes room leaves a page centred, wide or narrow, and takes it once", async ({
  playwright,
  page,
}) => {
  // The default browser hides scrollbars; this one shows them as a mouse on macOS does.
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const context = await browser.newContext({
      storageState: await page.context().storageState(),
      viewport: { width: 1440, height: 700 },
    });
    const shown = await context.newPage();
    await shown.goto(`${BASE}/settings/appearance`);
    await expect(shown.locator(`${PAGE} h1`).first()).toBeVisible();
    const frame = shown.locator(`${PAGE} [data-slot=page-frame]`);
    const measure = () =>
      frame.evaluate((el) => {
        const [f, c] = [el, el.firstElementChild].map((e) => e.getBoundingClientRect());
        // What the page shows stands inside the column's gutter.
        const { paddingLeft, paddingRight } = getComputedStyle(el.firstElementChild);
        return {
          taken: el.offsetWidth - el.clientWidth,
          before: c.left + parseFloat(paddingLeft) - f.left,
          after: f.right - c.right + parseFloat(paddingRight),
        };
      });
    const wide = await measure();
    expect(wide.taken).toBeGreaterThan(0);
    expect(Math.abs(wide.before - wide.after)).toBeLessThan(0.6);
    await shown.setViewportSize({ width: 390, height: 700 });
    await expect.poll(async () => (await measure()).before).toBeLessThan(wide.before);
    const narrow = await measure();
    expect(narrow.taken).toBe(wide.taken);
    expect(Math.abs(narrow.before - narrow.after)).toBeLessThan(0.6);
  } finally {
    await browser.close();
  }
});

for (const width of [1440, 390]) {
  test(`a page that opens before the server answers draws each thing once, in its place (${width})`, async ({
    page,
  }) => {
    test.setTimeout(480_000); // every page, each opened with the answers held back
    let hold = 0;
    await page.routeWebSocket(/\/api\//, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) =>
        hold > 0 ? setTimeout(() => socket.send(message), hold) : socket.send(message),
      );
    });
    await open(page, "account", { width, height: 4000 });
    hold = 600;
    const moved = {};
    for (const path of [
      "usage",
      "conversations",
      "general",
      "appearance",
      "notifications",
      "keyboard",
      "device",
      "users",
      "sandbox",
      "network",
      "backup",
      "plugins",
      "developer",
      "about",
      "account",
    ]) {
      const found = await page.evaluate(async (to) => {
        const named =
          "h1, [data-slot=inset-group-label], [data-slot=item-title], button, [role=switch]";
        const drawn = () =>
          [...document.querySelectorAll("[data-settings-page]")].flatMap((root) =>
            [...root.querySelectorAll(named)].filter((el) =>
              el.checkVisibility({ visibilityProperty: true }),
            ),
          );
        const name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim();
        // The page being left stays on screen until the next one is ready: it is not measured.
        const before = new Map(drawn().map((el) => [el, name(el)]));
        history.pushState(null, "", to);
        dispatchEvent(new PopStateEvent("popstate", { state: null }));
        const first = new Map();
        const moves = new Set();
        const end = performance.now() + 2500;
        while (performance.now() < end) {
          await new Promise(requestAnimationFrame);
          for (const el of drawn()) {
            if (before.get(el) === name(el)) continue;
            const { left, top } = el.getBoundingClientRect();
            const at = first.get(el);
            if (at === undefined || at.name !== name(el))
              first.set(el, { name: name(el), left, top });
            else if (Math.abs(at.left - left) > 1 || Math.abs(at.top - top) > 1) moves.add(at.name);
          }
        }
        return [...moves];
      }, `/settings/${path}`);
      if (found.length > 0) moved[path] = found;
    }
    expect(moved).toEqual({});
  });
}

const NOTHING = {
  traces: 0,
  agentState: 0,
  workspaces: 0,
  scratchpads: 0,
  caches: 0,
  logs: 0,
  plugins: 0,
  other: 0,
};
const MB = 1024 ** 2;
/** What the server says of storage before its first measurement has ended, and after it. */
function storageAnswers({ admin, categories, bytes }) {
  const project = (projectId, bytes, agents) => ({
    projectId,
    name: projectId,
    path: `/Users/someone/.penguin/data/${projectId}`,
    bytes,
    categories: { ...NOTHING, traces: bytes },
    agents: agents.map((name) => ({ agentId: name, name, bytes: MB, categories: NOTHING })),
  });
  const usage = {
    measuredAt: new Date(Date.now() - 180_000).toISOString(),
    measuring: false,
    bytes,
    categories,
    // The largest comes last by name, so an order shown before the sizes would change.
    projects: [
      project("website", 700 * MB, ["Writer"]),
      project("default_project", 300 * MB, ["General Agent"]),
      project("empty", 0, []),
    ],
    ...(admin && {
      server: {
        root: "/Users/someone/.penguin/data",
        bytes,
        categories,
        otherProjects: { count: 2, bytes: 5 * MB },
        entries: [{ name: "web.db", category: "other", bytes: MB }],
      },
    }),
  };
  const unknown = (of) => ({ ...of, bytes: 0, categories: NOTHING });
  const unmeasured = {
    ...unknown(usage),
    measuredAt: null,
    measuring: true,
    projects: usage.projects
      .map((p) => ({ ...unknown(p), agents: [] }))
      .sort((a, b) => (a.projectId < b.projectId ? -1 : 1)),
    ...(admin && {
      server: { ...unknown(usage.server), otherProjects: { count: 2, bytes: 0 }, entries: [] },
    }),
  };
  return { unmeasured, usage };
}
const EVERY_KIND = Object.fromEntries(Object.keys(NOTHING).map((k, i) => [k, (i + 1.5) * 27 * MB]));
const ONE_KIND = { ...NOTHING, other: 12 * MB };

/** A first measurement that ends without one. */
const FAILS = null;
const FAILURE =
  "EACCES: permission denied, scandir '/Users/someone/.penguin/data/website/a-folder-with-a-long-name'";
for (const [who, looks, categories] of [
  ["an admin", { width: 1440 }, EVERY_KIND],
  ["an admin", { width: 390 }, EVERY_KIND],
  ["an admin", { width: 390, lang: "en", textSize: "xl" }, EVERY_KIND],
  ["an admin", { width: 1440, lang: "en" }, ONE_KIND],
  ["a member", { width: 1440, textSize: "xl" }, EVERY_KIND],
  ["a member", { width: 390 }, ONE_KIND],
  ["an admin", { width: 390 }, FAILS],
  ["a member", { width: 1440, textSize: "xl" }, FAILS],
  ["an admin", { width: 390, lang: "en", textSize: "xl" }, ONE_KIND],
  ["an admin", { width: 390, lang: "en", textSize: "xl" }, FAILS],
  ["an admin", { width: 560, lang: "en" }, ONE_KIND],
]) {
  const kinds =
    categories === FAILS
      ? "none, it fails"
      : categories === ONE_KIND
        ? "one kind of file"
        : "every kind of file";
  test(`the storage sizes arrive where their place was kept (${who}, ${Object.values(looks).join(" ")}, ${kinds})`, async ({
    page,
  }) => {
    const { unmeasured, usage } = storageAnswers({
      admin: who === "an admin",
      categories: categories ?? NOTHING,
      // The widest figure and a narrow one: neither may move what stands beside or under it.
      bytes: (categories === EVERY_KIND ? 1000.5 : 12) * MB,
    });
    const answer =
      categories === FAILS ? { ...unmeasured, measuring: false, error: FAILURE } : usage;
    const socket = await watchSocket(page);
    const { promise: ended, resolve: end } = Promise.withResolvers();
    socket.answer("GET", "/api/me/storage", { status: 200, body: unmeasured });
    socket.answer("GET", "/api/me/storage?wait=1", async () => {
      await ended;
      return { status: 200, body: answer };
    });
    await open(page, "conversations", { height: 4000, ...looks });
    const boxes = () =>
      page.evaluate((root) => {
        const all = document.querySelectorAll(
          `${root} [data-slot=inset-group], ${root} [data-slot=inset-group-label], ${root} [data-slot=item]`,
        );
        return [...all].map((el) => {
          const { top, height } = el.getBoundingClientRect();
          return [Math.round(top), Math.round(height)];
        });
      }, PAGE);
    const waiting = page.locator(`${PAGE} [data-slot=skeleton]`);
    await expect(waiting.first()).toBeVisible();
    await expect(page.locator(`${PAGE} [data-settings-anchor=temporary-files]`)).toBeVisible();
    const before = await boxes();
    end();
    await expect(waiting).toHaveCount(0);
    if (categories === FAILS) {
      const alert = page.locator(`${PAGE} [role=alert]`);
      await expect(alert).toContainText("EACCES");
      expect(await alert.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    } else await expect(page.getByRole("button", { name: "website", exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await boxes()).toEqual(before);
  });
}

for (const lang of ["zh", "en"]) {
  test(`a control beside its text leaves the text room, at every width between a phone and a desktop (${lang})`, async ({
    page,
  }) => {
    test.slow(); // five pages at forty widths
    await open(page, "account", { lang });
    const squeezed = {};
    for (const path of [
      "account",
      "appearance",
      "network",
      "plugins/sources",
      "plugins/requests",
    ]) {
      await page.evaluate((to) => {
        history.pushState(null, "", to);
        dispatchEvent(new PopStateEvent("popstate", { state: null }));
      }, `/settings/${path}`);
      await page.waitForTimeout(1500);
      for (let width = 448; width <= 1072; width += 16) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        const rows = await page
          .locator(
            `${PAGE} [data-slot=inset-group-content] [data-slot=item]:has(> [data-slot=item-actions])`,
          )
          .evaluateAll((all) => {
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
            return all.flatMap((row) => {
              const [text, control] = ["content", "actions"].map((part) =>
                row.querySelector(`:scope > [data-slot=item-${part}]`)?.getBoundingClientRect(),
              );
              if (text === undefined || control.top >= text.bottom - 1) return [];
              return text.width < 11 * rem - 1 ? [row.textContent.slice(0, 20)] : [];
            });
          });
        for (const row of rows) (squeezed[`${path}: ${row}`] ??= []).push(width);
      }
    }
    expect(squeezed).toEqual({});
  });
}
