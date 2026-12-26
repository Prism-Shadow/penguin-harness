/**
 * A channel message body, via react-dom/server static markup (node env, no DOM): Markdown
 * renders — headings, lists, tables, fenced code — while the `@mentions` around it stay chips
 * that resolve an employee's name and mark the ones addressing the reader; a mention inside
 * code stays literal; and a single typed newline stays a line break rather than folding into a
 * space, which is what the composer's Shift+Enter promises. A file the message cites reads as
 * a capsule with its name or label, the mentions beside it still chips.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ChannelMessageBody,
  ChannelReaderProvider,
} from "@prismshadow/penguin-library-organization/web/company/channel-markdown";
import { zh } from "@prismshadow/penguin-web/internal";

const reader = {
  names: new Map([["ceo", "Ada CEO"]]),
  titles: new Map([["ceo", "Chief Executive"]]),
  me: "alice",
  employeeIds: new Set(["ceo"]),
};

const render = (text: string) =>
  renderToStaticMarkup(
    createElement(ChannelReaderProvider, {
      reader,
      children: createElement(ChannelMessageBody, { text, projectId: "default_project" }),
    }),
  );

describe("channel message Markdown", () => {
  it("renders headings, lists and tables instead of their markers", () => {
    const html = render("## Plan\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |");
    expect(html).toContain("<h2>Plan</h2>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<table");
    expect(html).not.toContain("## Plan");
  });

  it("keeps a fenced block's content literal, mention included", () => {
    const html = render("```\n@ceo ls\n```");
    expect(html).toContain("@ceo ls");
    expect(html).not.toContain("Ada CEO");
  });

  it("keeps a mention inside inline code literal", () => {
    const html = render("write `@ceo` to reach it");
    expect(html).toContain("<code>@ceo</code>");
    expect(html).not.toContain("Ada CEO");
  });

  it("links open in a new tab", () => {
    const html = render("see [docs](https://example.com)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
  });
});

describe("mentions inside a message body", () => {
  it("resolves an employee's name and keeps the raw token in the tooltip", () => {
    const html = render("@ceo 先看一下");
    expect(html).toContain('data-token="@ceo"');
    expect(html).toContain("@Ada CEO");
    // The title follows the name inside the chip, so the reader sees what the person does.
    expect(html).toContain("(Chief Executive)");
    expect(html).not.toContain(zh.company.channels.mentionsYou);
  });

  it("marks a mention that addresses the reader", () => {
    const html = render("@user:alice 这条是给你的");
    expect(html).toContain('data-token="@user:alice"');
    expect(html).toContain(zh.company.channels.mentionsYou);
  });

  it("survives inside a list item and a heading", () => {
    const html = render("# @ceo\n\n- ping @ceo");
    expect(html).toContain("<h1>");
    expect(html).toContain("<li>");
    expect((html.match(/@Ada CEO/g) ?? []).length).toBe(2);
  });

  it("leaves a message with no mention as one paragraph", () => {
    const html = render("just a note");
    expect(html).toContain("<p>just a note</p>");
    expect(html.match(/<p>/g)?.length).toBe(1);
  });
});

describe("typed line breaks", () => {
  it("keeps a single newline as a break rather than a space", () => {
    const html = render("first line\nsecond line");
    expect(html).toContain("<br/>");
    expect(html).toContain("first line");
    expect(html).toContain("second line");
  });

  it("still separates paragraphs on a blank line", () => {
    const html = render("one\n\ntwo");
    expect(html).toContain("<p>one</p><p>two</p>");
  });
});

describe("cited files", () => {
  const DIR = "<app_data_dir>/organizations/co_open_source_team/workspace/growth";

  it("reads a cited file by its label, with the mention beside it still a chip", () => {
    const html = render(`@ceo [Weekly submissions](${DIR}/weekly-submissions.md) is ready`);
    expect(html).toContain(">Weekly submissions</span></button>");
    expect(html).toContain("Ada CEO");
    expect(html).not.toContain("](");
  });

  it("reads a bare path by its file name, across a typed line break", () => {
    const html = render(`Details:\n${DIR}/weekly-submissions.md`);
    expect(html).toContain("<br/>");
    expect(html).toContain(">weekly-submissions.md</span></button>");
  });
});
