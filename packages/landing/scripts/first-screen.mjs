/**
 * What the home page's HTML brings along so that its first paint is the finished first screen: its
 * styles, the first picture of the app's film (for the visitor's language, screen and motion
 * setting), and the dark of the stage for the navigation bar. All of it would otherwise come only
 * after the page's code.
 */

/** Runs in the page, before anything is painted. Its choices are those of opening.tsx. */
function arrive(pictures) {
  var lang = null;
  try {
    lang = localStorage.getItem("penguin-site.lang");
  } catch {}
  if (lang !== "zh" && lang !== "en") lang = /^zh/i.test(navigator.language) ? "zh" : "en";
  var film = matchMedia("(max-width: 767px)").matches ? "phone" : "opening";
  var end = matchMedia("(prefers-reduced-motion: reduce)").matches ? "-end" : "";
  var link = document.createElement("link");
  link.rel = "preload";
  link.as = "image";
  link.fetchPriority = "high";
  link.href = pictures[film + "-" + lang + end];
  document.head.append(link);
  // A link into the page may land below the stage: the page finds out where (stage.tsx).
  if (location.hash) return;
  document.documentElement.setAttribute("data-on-stage", "");
  document.documentElement.setAttribute("data-arriving", "");
}

const FILMS = ["phone", "opening"].flatMap((film) =>
  ["zh", "en"].flatMap((lang) => [`${film}-${lang}`, `${film}-${lang}-end`]),
);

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
  return `<script>(${arrive})(${JSON.stringify(pictures)})</script>${styles.join("")}`;
}
