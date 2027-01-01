/** Whether each component has a document for each reader. A gap is a result, not an error. */
import path from "node:path";
import { READERS } from "./types";
import type { CheckedDocument, Checklist, Footprint, Guide, MapDocument } from "./types";

/** A file by its name; a Skill, whose file is always `SKILL.md`, by its folder's. */
function fileName({ href, path: file }: Guide): string {
  const whole = file ?? new URL(href.en).pathname;
  const name = path.posix.basename(whole);
  return name === "SKILL.md" ? path.posix.basename(path.posix.dirname(whole)) : name;
}

const guideOf = (guide: Guide): CheckedDocument | null => {
  if (guide.href.en === "") return null;
  const name = fileName(guide);
  return { title: { zh: name, en: name }, href: guide.href, size: guide.size.en };
};

/** The column is narrow, and the address leads to the page a section is on. */
const pageOf = ({ title, section, href, size }: MapDocument): CheckedDocument => ({
  title: section ?? title,
  href,
  size,
});

/** From what the build has already found to exist, so no entry leads nowhere. */
export const buildChecklist = (footprints: Readonly<Record<string, Footprint>>): Checklist =>
  Object.fromEntries(
    Object.entries(footprints).map(([id, { guides, documents }]) => [
      id,
      {
        person: documents.person.slice(0, 1).map(pageOf)[0] ?? null,
        agent: guideOf(guides.agent),
        developer: guideOf(guides.developer),
      },
    ]),
  );

/** The gaps, a line each. */
export const gapsOf = (checklist: Checklist): string[] =>
  Object.entries(checklist).flatMap(([id, row]) =>
    READERS.filter((reader) => row[reader] === null).map(
      (reader) => `${id} has no document for ${reader === "person" ? "a person" : `the ${reader}`}`,
    ),
  );
