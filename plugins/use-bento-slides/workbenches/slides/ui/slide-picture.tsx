// A slide in miniature, painted from its own data: the first page of a deck in a list, a layout to
// start from. It shows what the layout is made of; the editor draws the slide itself.
import { memo, type CSSProperties } from "react";
import { AspectRatio } from "@prismshadow/penguin-kit";
import type { Cover, DeckElement } from "./types.js";

const SIZE = { width: 1280, height: 720 };

/** A text element's words, a line for each line it breaks into. */
function wordsOf(html: string): string {
  const lines = html.replace(/<br\s*\/?>|<\/(?:p|div|li|h\d)>/gi, "\n");
  return new DOMParser().parseFromString(lines, "text/html").body.textContent.trimEnd();
}

function Element({ item, cover }: { item: DeckElement; cover: Cover }) {
  const { width, height } = cover.size ?? SIZE;
  // Measures and colours are the slide's own, never the page's.
  const cqw = (px: number) => `${(px / width) * 100}cqw`;
  const place: CSSProperties = {
    left: `${((item.x ?? 0) / width) * 100}%`,
    top: `${((item.y ?? 0) / height) * 100}%`,
    width: `${((item.w ?? 0) / width) * 100}%`,
    height: `${((item.h ?? 0) / height) * 100}%`,
    opacity: typeof item["opacity"] === "number" ? item["opacity"] : 1,
  };
  if (item.type === "text")
    return (
      <span
        className="absolute overflow-hidden wrap-break-word whitespace-pre-wrap"
        style={{
          ...place,
          // ui-allow fixed-color, hand-color: the ink Bento gives a text without one; a deck keeps its own colours
          color: item.color ?? cover.theme?.color ?? "#222222",
          fontFamily: item.fontFamily ?? cover.theme?.fontFamily,
          fontSize: cqw(item.fontSize ?? 24),
          fontWeight: item.fontWeight,
          lineHeight: item.lineHeight ?? 1.2,
          textAlign: item["align"] as CSSProperties["textAlign"],
        }}
      >
        {wordsOf(item.html ?? "")}
      </span>
    );
  // A chart, a table or a picture is a block of the slide's own colours: enough to tell decks apart.
  const fill = item.type === "shape" ? item.fill : (cover.theme?.accent ?? "#8A8A8A");
  return (
    <span
      className="absolute"
      style={{
        ...place,
        backgroundColor: fill,
        // ui-allow hand-size: an ellipse the deck's author drew, as wide and high as they made it
        borderRadius:
          item["shape"] === "ellipse"
            ? "50%"
            : typeof item["radius"] === "number"
              ? cqw(item["radius"])
              : undefined,
        ...(item.type !== "shape" && { opacity: 0.2 }),
      }}
    />
  );
}

export const SlidePicture = memo(function SlidePicture({ cover }: { cover: Cover | null }) {
  const { width, height } = cover?.size ?? SIZE;
  return (
    <AspectRatio framed ratio={width / height} aria-hidden="true" className="@container w-full">
      {cover && (
        <span
          className="absolute inset-0"
          style={{
            // ui-allow fixed-color, hand-color: the paper Bento gives a slide without one
            backgroundColor: cover.slide.background ?? cover.theme?.background ?? "#FFFFFF",
          }}
        >
          {cover.slide.elements?.map((item, at) => (
            <Element key={at} item={item} cover={cover} />
          ))}
        </span>
      )}
    </AspectRatio>
  );
});
