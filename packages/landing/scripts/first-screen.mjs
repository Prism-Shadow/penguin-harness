/**
 * What the home page's HTML brings along so that the finished first screen follows the loading
 * picture as soon as it can: its styles and the first picture of the app's film, for the visitor's
 * theme, screen and motion setting. Both would otherwise be asked for only by the page's
 * code. So would the two listing badges: they are under way early too, after all that is the page's
 * own, and nothing waits for them.
 */
import artwork from "../src/components/listing-badges/artwork.json" with { type: "json" };

/** Runs in the page, before anything is painted. Its choices are those of opening.tsx. */
function arrive(pictures) {
  var film = matchMedia("(max-width: 767px)").matches ? "phone" : "opening";
  var end = matchMedia("(prefers-reduced-motion: reduce)").matches ? "-end" : "";
  var link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.fetchPriority = "high";
  var mode = document.documentElement.classList.contains("dark") ? "" : "-light";
  link.href = pictures[film + "-en" + mode + end];
  document.head.append(link);
}

const FILMS = ["phone", "opening"].flatMap((film) =>
  ["", "-light"].flatMap((mode) => [`${film}-en${mode}`, `${film}-en${mode}-end`]),
);

const attribute = (text) => text.replaceAll("&", "&amp;");
const BADGES = [
  ...artwork.hosts.map((host) => `<link rel="preconnect" href="${host}">`),
  ...[artwork.productHunt, artwork.watcha].map(
    (src) => `<link rel="preload" as="image" fetchpriority="low" href="${attribute(src)}">`,
  ),
].join("");

/** The tags, from Vite's manifest and the page's chunk in it. */
export function firstScreenTags(manifest, page, base) {
  const pictures = Object.fromEntries(
    FILMS.map((name) => {
      const picture = manifest[`src/sections/stage/film/${name}.webp`];
      if (!picture) throw new Error(`[postbuild] the manifest has no first picture ${name}`);
      return [name, `${base}/${picture.file}`];
    }),
  );
  const styles = (page.css ?? []).map(
    (file) => `<link rel="stylesheet" crossorigin href="${base}/${file}">`,
  );
  return `<script>(${arrive})(${JSON.stringify(pictures)})</script>${styles.join("")}${BADGES}`;
}

/**
 * A stylesheet in the head holds back the first paint. After the loading picture it holds back only
 * what comes after it, and the page's code, which still waits for it.
 */
export function stylesAfterBoot(html) {
  const styles = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
  const head = styles.reduce((rest, style) => rest.replace(style, ""), html);
  return head.replace('<div id="root">', () => `${styles.join("")}<div id="root">`);
}
