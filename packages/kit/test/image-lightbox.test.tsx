// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "../src/components/dialog";
import { ImageLightbox, ImageLightboxContent, ImageLightboxTrigger } from "../src/components/image";

// The enlarged picture: a click shows it at its own size, and so do Enter and Space.

let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 60))));
const popup = () => document.querySelector<HTMLElement>('[data-slot="image-lightbox-content"]')!;
const picture = () => popup().querySelector("img")!;
const press = (key: string) =>
  act(
    () =>
      void picture().dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      ),
  );

async function open(alt: string) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root!.render(
      <ImageLightbox>
        <ImageLightboxTrigger>
          <img src="a.png" alt={alt} />
        </ImageLightboxTrigger>
        <ImageLightboxContent src="a.png" alt={alt} />
      </ImageLightbox>,
    ),
  );
  act(() => host.querySelector("button")!.click());
  await settle();
}

it("switches size from the keyboard as from the pointer", async () => {
  await open("A map");
  expect(picture().tabIndex).toBe(0);
  expect(picture().getAttribute("role")).toBe("button");
  for (const key of ["Enter", " "]) {
    expect(popup().dataset.zoom).toBe("fit");
    expect(picture().getAttribute("aria-pressed")).toBe("false");
    press(key);
    expect(popup().dataset.zoom).toBe("actual");
    expect(picture().getAttribute("aria-pressed")).toBe("true");
    act(() => picture().click());
  }
  press("a");
  expect(popup().dataset.zoom).toBe("fit");
});

it("says what the picture is and what a press does, and leaves the first focus on Close", async () => {
  await open("A map");
  expect(picture().getAttribute("aria-label")).toBe("A map, Actual size");
  expect(document.activeElement?.getAttribute("data-slot")).toBe("image-lightbox-close");
});

it("brings its own dark scrim when it opens from a dialog", async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root!.render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Details</DialogTitle>
          <ImageLightbox>
            <ImageLightboxTrigger>
              <img src="a.png" alt="A map" />
            </ImageLightboxTrigger>
            <ImageLightboxContent src="a.png" alt="A map">
              A caption
            </ImageLightboxContent>
          </ImageLightbox>
        </DialogContent>
      </Dialog>,
    ),
  );
  await settle();
  act(() => document.querySelector<HTMLElement>('[data-slot="image-lightbox-trigger"]')!.click());
  await settle();
  expect(popup()).not.toBeNull();
  expect(document.querySelector('[data-slot="image-lightbox-overlay"]')).not.toBeNull();
});
