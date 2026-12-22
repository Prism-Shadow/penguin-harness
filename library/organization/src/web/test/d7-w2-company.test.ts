/**
 * Round d7 company pins (W2), each with the earlier state it must keep:
 *
 * - W2-01: the channel composer's textarea adds only a bottom inset; the kit's transparent top
 *   border is the top one, so the one-line text sits centred with Send on its line. The mention
 *   layer still copies the textarea's box (syncLayer), padding and border included.
 * - W2-02 (DL): the channel composer is the raised PromptInput, as chat; the group stays as tall
 *   as its text.
 * - W2-03 (DM): a ticket is the kit's interactive Item on the card fill with a pointer; the drag
 *   props, the dimmed lifted source and the unselectable face stay (d3 W5).
 * - K1-01 wells: the org chart canvas and the ticket columns' drop-target highlight are the
 *   recessed surface, so cards keep their step in dark; the drop column keeps the kit's accent
 *   wash (text-accent-foreground opts out of the Web App's brand-accent rule).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../company/${name}`, import.meta.url)), "utf8");
const composer = read("channel-composer.tsx");
const tickets = read("tickets-page.tsx");
const chart = read("org-chart-page.tsx");

describe("channel composer", () => {
  it("adds no top padding over the kit's border inset", () => {
    expect(composer).toContain('className="relative min-h-0 pb-3"');
    expect(composer).not.toMatch(/className="relative min-h-0 (py|pt)-/);
  });
  it("is the raised composer, one line tall at rest", () => {
    expect(composer).toMatch(/<PromptInput\s[^>]*variant="raised"/);
    expect(composer).toContain("*:data-[slot=prompt-input-group]:h-auto");
  });
  it("keeps the mention layer copying the textarea's box", () => {
    expect(composer).toContain("padding: cs.padding,");
    expect(composer).toContain("borderWidth: cs.borderWidth,");
  });
});

describe("ticket card", () => {
  it("is the interactive Item on the card fill with a pointer", () => {
    expect(tickets).toMatch(/<Item\s+variant="outline"\s+size="sm"[\s\S]{0,200}?\binteractive\b/);
    expect(tickets).toContain(
      '"cursor-pointer bg-card text-start select-none [-webkit-touch-callout:none]"',
    );
  });
  it("keeps the drag and the dimmed lifted source (d3 W5)", () => {
    expect(tickets).toContain("{...drag.cardProps(t)}");
    expect(tickets).toContain('lifted?.ticket.ticketId === t.ticketId && "opacity-40"');
  });
  it("highlights columns on the recessed plane and keeps the accent wash on the drop column", () => {
    expect(tickets).toContain('"bg-accent text-accent-foreground ring-2 ring-ring"');
    expect(tickets).not.toContain('"bg-muted/50"');
    expect(tickets.match(/"bg-surface"/g)).toHaveLength(2);
  });
});

describe("org chart canvas", () => {
  it("is the recessed well", () => {
    expect(chart).toContain("rounded-xl bg-surface outline-none");
    expect(chart).not.toContain("bg-muted/40");
  });
});
