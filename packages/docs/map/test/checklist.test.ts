import { describe, expect, it } from "vitest";
import { buildChecklist, gapsOf } from "../src/checklist";
import type { Footprint, Guide } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const guide = (path: string): Guide => ({
  href: text(`https://example.com/${path}`),
  size: { zh: 7, en: 9 },
  path,
});
const page = (title: string) => ({ title: text(title), href: text(`/docs/${title}/`), size: 3 });
const footprint = (person: string[], agent: string): Footprint =>
  ({
    guides: {
      // The place on the map itself, which is no document.
      person: { href: text("/map/chat/"), size: { zh: 1, en: 1 } },
      agent: guide(agent),
      developer: guide("dev/chat.md"),
    },
    documents: { person: person.map(page), agent: [], developer: [] },
  }) as unknown as Footprint;

describe("the document each reader has", () => {
  const checklist = buildChecklist({
    chat: footprint(["chat", "goal"], "use/chat.md"),
    search: footprint([], "plugins/kit/skills/search/SKILL.md"),
  });

  it("is the first page of the documentation, and for the others a file by its name", () => {
    expect(checklist.chat).toEqual({
      person: { title: text("chat"), href: text("/docs/chat/"), size: 3 },
      agent: { title: text("chat.md"), href: text("https://example.com/use/chat.md"), size: 9 },
      developer: { title: text("chat.md"), href: text("https://example.com/dev/chat.md"), size: 9 },
    });
  });

  it("shows a section by its own title, without the page's", () => {
    const print = footprint(["chat"], "use/a2ui.md");
    const section = { ...page("Chat: Rich output"), section: text("Rich output") };
    const documents = { ...print.documents, person: [section] };
    expect(buildChecklist({ a2ui: { ...print, documents } }).a2ui!.person).toEqual({
      title: text("Rich output"),
      href: section.href,
      size: 3,
    });
  });

  it("names a Skill by its folder", () => {
    expect(checklist.search!.agent!.title.en).toBe("search");
  });

  it("is missing for a person whom only the map tells about it", () => {
    expect(checklist.search!.person).toBeNull();
    expect(gapsOf(checklist)).toEqual(["search has no document for a person"]);
  });
});
