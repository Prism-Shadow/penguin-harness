/**
 * A file's icon, by what the file is: the language's or format's own mark where it has one
 * people know, else the glyph of its kind (a picture, an archive, a table). The hue is part of
 * the sign, so two files in one sentence or list are told apart before their names are read; it
 * comes from the theme's icon hues, and the shape alone still says the kind.
 */
import { ICON_SIZE } from "../../../icon-scale";
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { ICONS } from "../icons";
import { LANGUAGE_LOGOS } from "../logos/language-logos";
import type { LanguageLogo } from "../logos/language-logos";
import type { IconTint } from "../sets";

type Mark = { tint: IconTint } & ({ logo: LanguageLogo } | { glyph: string });

const OTHER: Mark = { glyph: ICONS.file, tint: "slate" };
const CONFIG: Mark = { glyph: ICONS.gear, tint: "slate" };
const DOCKER: Mark = { logo: "docker", tint: "blue" };

const BY_EXTENSION: ReadonlyMap<string, Mark> = new Map(
  (
    [
      ["ts mts cts", { logo: "typescript", tint: "blue" }],
      ["js mjs cjs", { logo: "javascript", tint: "amber" }],
      ["tsx jsx", { logo: "react", tint: "teal" }],
      ["vue", { logo: "vue", tint: "green" }],
      ["py pyi", { logo: "python", tint: "blue" }],
      ["rs", { logo: "rust", tint: "orange" }],
      ["go", { logo: "go", tint: "teal" }],
      ["java", { logo: "java", tint: "red" }],
      ["kt kts", { logo: "kotlin", tint: "violet" }],
      ["swift", { logo: "swift", tint: "orange" }],
      ["rb", { logo: "ruby", tint: "red" }],
      ["php", { logo: "php", tint: "violet" }],
      ["c h", { logo: "c", tint: "blue" }],
      ["cc cpp cxx hpp", { logo: "cpp", tint: "blue" }],
      ["html htm", { logo: "html", tint: "orange" }],
      ["css scss sass less", { logo: "css", tint: "violet" }],
      ["json jsonl jsonc", { logo: "json", tint: "amber" }],
      ["md mdx markdown", { logo: "markdown", tint: "blue" }],
      ["sh bash zsh", { logo: "shell", tint: "green" }],
      ["ps1 bat cmd", { glyph: ICONS.terminalPrompt, tint: "blue" }],
      ["cs xml ipynb lua r", { glyph: ICONS.angleBrackets, tint: "blue" }],
      ["sql db sqlite sqlite3", { glyph: ICONS.database, tint: "violet" }],
      ["yaml yml toml ini conf env", CONFIG],
      ["csv tsv xls xlsx ods parquet", { glyph: ICONS.tiles, tint: "green" }],
      ["ppt pptx odp key", { glyph: ICONS.barChart, tint: "orange" }],
      ["doc docx odt rtf", { glyph: ICONS.textLines, tint: "blue" }],
      ["pdf", { glyph: ICONS.bookOpen, tint: "red" }],
      ["txt log rst", { glyph: ICONS.textLines, tint: "slate" }],
      [
        "png jpg jpeg gif webp svg bmp ico heic avif tif tiff",
        { glyph: ICONS.image, tint: "pink" },
      ],
      ["mp4 webm mov mkv avi", { glyph: ICONS.play, tint: "red" }],
      ["mp3 wav flac ogg m4a aac", { glyph: ICONS.speaker, tint: "teal" }],
      ["zip tar gz tgz bz2 xz 7z rar zst", { glyph: ICONS.archive, tint: "amber" }],
    ] as [string, Mark][]
  ).flatMap(([extensions, mark]) => extensions.split(" ").map((e): [string, Mark] => [e, mark])),
);

/** The mark of the file at `path`, by its extension, or by its whole name where that says more. */
function fileMark(path: string): Mark {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  if (/^(?:dockerfile|containerfile)(?:\.|$)/i.test(name)) return DOCKER;
  if (/^\.env(?:\.|$)/.test(name)) return CONFIG;
  const dot = name.lastIndexOf(".");
  return (dot > 0 && BY_EXTENSION.get(name.slice(dot + 1).toLowerCase())) || OTHER;
}

export interface FileTypeIconProps {
  /** The file's path, or its name alone. */
  path: string;
  size?: number;
  className?: string;
}

export function FileTypeIcon({
  path,
  size = ICON_SIZE.inlineGlyph,
  className = "",
}: FileTypeIconProps) {
  const mark = fileMark(path);
  return (
    <span
      data-slot="file-type-icon"
      className={`inline-flex shrink-0 ${className}`}
      style={{ color: `var(--ui-icon-tint-${mark.tint})` }}
    >
      {"logo" in mark ? (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <path d={LANGUAGE_LOGOS[mark.logo]} />
        </svg>
      ) : (
        <GlyphIcon d={mark.glyph} size={size} />
      )}
    </span>
  );
}
