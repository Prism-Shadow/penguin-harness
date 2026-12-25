// @vitest-environment jsdom
/**
 * An overlay drawn in the body goes with its page (components/overlays/body-portal). The workspace
 * keeps a left page in memory under a hidden `<Activity>`.
 *
 * - Given an open dialog, when its page is hidden, then the dialog is not shown, Escape is no longer
 *   its own, and it does not hold the keyboard; when the page comes back it is shown again with what
 *   was typed, and Escape closes it.
 * - A lightbox and a menu go the same way.
 * - One that opens after its page was left waits, hidden, until the page comes back.
 * - Without an `<Activity>` around it an overlay is simply shown.
 * - Every overlay of the package that a page opens is drawn with it.
 */
import { readFileSync, globSync } from "node:fs";
import { Activity, createElement, useLayoutEffect } from "react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dropdown, Lightbox, Modal, hasEscLayers } from "../src/index";
import { Dialog, DialogContent } from "../src/primitives/dialog";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const field = createElement("input", { id: "name", defaultValue: "" });
const overlays: Record<string, (onClose: () => void) => ReactElement> = {
  modal: (onClose) =>
    createElement(Modal, { open: true, title: "Add group", onClose, children: field }),
  dialog: (onClose) =>
    createElement(Dialog, { open: true, onClose }, createElement(DialogContent, null, field)),
  lightbox: (onClose) =>
    createElement(Lightbox, {
      open: true,
      src: "a.png",
      alt: "Harbour",
      onClose,
      errorContent: field,
    }),
  menu: (onClose) =>
    createElement(Dropdown, {
      open: true,
      setOpen: (open: boolean) => !open && onClose(),
      portal: { direction: "down", align: "left" },
      button: null,
      children: createElement("button", { role: "menuitem" }, "Rename"),
    }),
};
const page = (shown: boolean, overlay: ReactElement) =>
  createElement(Activity, { mode: shown ? "visible" : "hidden", children: overlay });
const drawn = () => {
  const box = document.body.lastElementChild!.lastElementChild!;
  return getComputedStyle(box).visibility;
};
const escape = () =>
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));

describe("an overlay in the body", () => {
  it.each(Object.keys(overlays))("%s goes with its page and comes back with it", async (kind) => {
    const onClose = vi.fn();
    const overlay = overlays[kind]!(onClose);
    const view = await mount(page(true, overlay));
    expect(hasEscLayers()).toBe(true);
    const typed = document.querySelector<HTMLInputElement>("#name");
    if (typed) typed.value = "Blue harbour";

    await view.rerender(page(false, overlay));
    expect(drawn()).toBe("hidden");
    expect(hasEscLayers()).toBe(false);
    escape();
    expect(onClose).not.toHaveBeenCalled();

    await view.rerender(page(true, overlay));
    expect(drawn()).not.toBe("hidden");
    expect(document.querySelector<HTMLInputElement>("#name")?.value).toBe(typed?.value);
    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each(Object.keys(overlays))("%s opened on a page that was left waits for it", async (kind) => {
    const onClose = vi.fn();
    const overlay = overlays[kind]!(onClose);
    const view = await mount(page(true, createElement("p")));
    await view.rerender(page(false, createElement("p")));
    await view.rerender(page(false, overlay));
    expect(drawn()).toBe("hidden");
    expect(hasEscLayers()).toBe(false);

    await view.rerender(page(true, overlay));
    expect(drawn()).not.toBe("hidden");
    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("is shown before what it holds takes the focus", async () => {
    let seen = "";
    const Field = () => {
      useLayoutEffect(() => {
        seen = drawn();
      });
      return field;
    };
    const overlay = createElement(Modal, {
      open: true,
      title: "Add group",
      onClose: () => {},
      children: createElement(Field),
    });
    const view = await mount(page(true, overlay));
    expect(seen).toBe("visible");
    await view.rerender(page(false, overlay));
    seen = "";
    await view.rerender(page(true, overlay));
    expect(seen).toBe("visible");
  });

  it("is shown where nothing hides it", async () => {
    await mount(overlays.modal!(() => {}));
    expect(drawn()).not.toBe("hidden");
  });

  it("is drawn by bodyPortal, but for what belongs to the window", () => {
    const own = globSync("src/**/*.tsx", { cwd: `${import.meta.dirname}/..` }).filter((file) =>
      /createPortal\(/.test(readFileSync(`${import.meta.dirname}/../${file}`, "utf8")),
    );
    expect(own.map((file) => file.split("/").at(-1)).sort()).toEqual([
      "body-portal.tsx",
      "command-palette.tsx",
      "progress-toasts.tsx",
      "toaster.tsx",
      "tooltip.tsx",
    ]);
  });
});
