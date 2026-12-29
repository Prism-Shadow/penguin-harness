// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, it } from "vitest";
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

it("says what the picture is and what a press does, and leaves the first focus on Close", async () => {
  await open("A map");
  expect(picture().getAttribute("aria-label")).toBe("A map, Actual size");
  expect(document.activeElement?.getAttribute("data-slot")).toBe("image-lightbox-close");
});
