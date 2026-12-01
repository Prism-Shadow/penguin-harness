/**
 * The public sites' shared components, as a page renders them (static markup, Node).
 *
 * - An article: every ## and ### heading carries the id its contents entry links to; a fenced
 *   block shows its code as text before any highlighter answers; with the docs' dialect a run
 *   of `tab="…"` fences becomes one tab strip showing only the first panel, and a `[!INFO]-`
 *   quote becomes a collapsed box with its title; a host's link adapter replaces the links
 *   while the headings stay the shared ones; a host's footnote options name the citations and
 *   label their list, and the label keeps the id every citation is described by; a run of
 *   citations reads as one bracketed group, each number its own link, tied to the text before it.
 * - The highlighter a site hands its articles colours a PowerShell and a JSON Lines fence with
 *   both themes baked in, and answers nothing for a language it does not carry.
 * - The footer: an external link opens a new tab and a route link renders through the host's
 *   router; without brand or columns it is one line of links.
 * - An article's contents mark the entry being read as the current location, and only that one.
 * - The docs sidebar marks the current page, lists sub-pages under their parent, and leads with
 *   a search button that names its shortcut.
 * - A code card mutes `#` comment lines only, and its copy button names the action.
 * - The site bar lists every page once, in the shared order, under the host's words, and marks
 *   the landing page's download page current when it is opened with a trailing slash.
 * - Its row ends in a closed "More" menu holding AMSP and the gallery, which reads as current
 *   while one of them is; the phone menu lists those two under "More" as a named group.
 * - The data pages' controls: a back link renders through the host's router and names where it
 *   goes back to; a view switch marks only the current view (selected as tabs, checked as a
 *   setting); a menu button the view has no use for stays mounted, greyed out and closed, and
 *   its hint says where it applies.
 */
import { createElement as h } from "react";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { SiteCodeCard } from "../src/components/site/site-code-card";
import { SiteFooter } from "../src/components/site/site-footer";
import { SiteNavLinks } from "../src/components/site/site-header";
import type { SiteLinkProps } from "../src/components/site/site-link";
import { landingPageAt, siteNavLinks } from "../src/components/site/site-nav";
import type { SiteNavLabels } from "../src/components/site/site-nav";
import { highlightSiteCode } from "../src/components/site/site-highlight";
import { extractToc } from "../src/components/site/markdown-text";
import { SITE_DOC_REMARK_PLUGINS, SiteMarkdown } from "../src/components/site/site-markdown";
import type { SiteMarkdownComponents } from "../src/components/site/site-markdown";
import { SiteBackLink } from "../src/components/site/site-back-link";
import { SiteMenuButton, SiteMenuCheck } from "../src/components/site/site-menu-button";
import { SiteSegmented } from "../src/components/site/site-segmented";
import { SiteSidebarNav } from "../src/components/site/site-sidebar";
import { SiteToc } from "../src/components/site/site-toc";
import { renderStatic } from "../src/testing";

const article = (body: string, extra: Partial<Parameters<typeof SiteMarkdown>[0]> = {}) =>
  renderStatic(h(SiteMarkdown, { variant: "doc", ...extra, children: body }));

/** A host's router link, told apart from a plain anchor by its marker. */
const routed = ({ href, ...props }: SiteLinkProps): ReactElement =>
  h("a", { ...props, href: `/base${href}`, "data-routed": "" });

describe("an article", () => {
  it("gives every ## and ### heading the id its contents entry links to", () => {
    const body = "## 安装参考\n\ntext\n\n### Tool Calls (streaming)\n\nmore";
    const html = article(body);
    for (const entry of extractToc(body)) expect(html).toContain(`id="${entry.id}"`);
  });

  it("shows a fenced block's code as text before a highlighter answers", () => {
    const html = article("```ts\nconst port = 7364;\n```", { highlight: highlightSiteCode });
    expect(html).toContain("<pre><code>const port = 7364;</code></pre>");
  });

  it("turns a run of tab fences into one strip showing only the first panel", () => {
    const html = article(
      '```bash tab="Linux"\ncurl install.sh\n```\n\n```powershell tab="Windows"\nirm install.ps1\n```',
      { remarkPlugins: SITE_DOC_REMARK_PLUGINS },
    );
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("curl install.sh");
    expect(html).not.toContain("irm install.ps1");
  });

  it("turns a marked quote into a collapsed box with its title", () => {
    const html = article("> [!INFO]- First launch blocked\n>\n> Allow it.", {
      remarkPlugins: SITE_DOC_REMARK_PLUGINS,
    });
    expect(html).toMatch(/<details class="[^"]*">\s*<summary[^>]*>First launch blocked/);
    expect(html).not.toContain("<details open");
  });

  it("takes the host's link adapter while keeping the shared headings", () => {
    const components: SiteMarkdownComponents = {
      a: ({ href, children }) => h("a", { href, target: "_blank" }, children),
    };
    const html = article("## Links\n\n[repo](https://example.test)", { components });
    expect(html).toContain('<a href="https://example.test" target="_blank">repo</a>');
    expect(html).toContain('id="links"');
  });

  it("names citations and labels their list with the host's footnote options", () => {
    const html = article("A claim.[^1]\n\n[^1]: A source.", {
      remarkRehypeOptions: {
        clobberPrefix: "",
        footnoteLabel: "References",
        footnoteLabelProperties: { className: ["refs"] },
      },
    });
    expect(html).toContain('href="#fn-1" id="fnref-1"');
    expect(html).toContain('aria-describedby="footnote-label"');
    expect(html).toMatch(/<h2 id="footnote-label" class="[^"]*">References<\/h2>/);
  });

  it("sets a run of citations as one bracketed group, each number its own link", () => {
    const html = article("A claim[^1][^2]. Another[^2].\n\n[^1]: One.\n[^2]: Two.");
    const ref = (n: number) => `<a [^>]*data-footnote-ref[^>]*>${n}</a>`;
    expect(html).toMatch(
      new RegExp(`A claim\u2060<sup class="site-cite">\\[${ref(1)},\u00a0${ref(2)}\\]</sup>\\.`),
    );
    expect(html).toMatch(
      new RegExp(`Another\u2060<sup class="site-cite">\\[${ref(2)}\\]</sup>\\.`),
    );
  });
});

describe("the site highlighter", () => {
  it("colours PowerShell and JSON Lines fences with both themes baked in", async () => {
    for (const [code, language] of [
      ["irm https://penguin.ooo/install.ps1 | iex", "ps1"],
      ['{"type":"event"}', "jsonl"],
    ] as const) {
      const html = await highlightSiteCode(code, language);
      expect(html, language).toContain("<span");
      expect(html, language).toContain("--shiki-dark");
    }
  });

  it("answers nothing for a language it does not carry", async () => {
    expect(await highlightSiteCode("IDENTIFICATION DIVISION.", "cobol")).toBeUndefined();
  });
});

describe("the footer", () => {
  it("opens an external link in a new tab and renders a route through the host's router", () => {
    const html = renderStatic(
      h(SiteFooter, {
        brand: { name: "PenguinHarness", logo: "/logo.svg", tagline: "Tagline" },
        columns: [
          {
            title: "Product",
            links: [
              { id: "blog", href: "/blog", label: "Blog", render: routed },
              { id: "repo", href: "https://example.test/repo", label: "Repo", external: true },
            ],
          },
        ],
        copyright: "© 2026",
      }),
    );
    expect(html).toMatch(/<a[^>]*href="\/base\/blog"[^>]*data-routed=""[^>]*>Blog<\/a>/);
    expect(html).toMatch(/<a[^>]*href="https:\/\/example.test\/repo"[^>]*target="_blank"/);
  });

  it("is one line of links without brand or columns", () => {
    const html = renderStatic(
      h(SiteFooter, {
        copyright: "© 2026",
        links: [{ id: "site", href: "/", label: "Home" }],
      }),
    );
    expect(html).toContain(">Home</a>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<ul");
  });
});

describe("an article's contents", () => {
  it("marks the entry being read as the current location, and only that one", () => {
    const html = renderStatic(
      h(SiteToc, {
        label: "On this page",
        entries: extractToc("## One\n\n### Two\n\n## Three"),
        activeId: "two",
      }),
    );
    expect(html.match(/aria-current="location"/g)).toHaveLength(1);
    expect(html).toMatch(/<a href="#two"[^>]*aria-current="location"/);
  });
});

describe("the docs sidebar", () => {
  const html = renderStatic(
    h(SiteSidebarNav, {
      label: "Docs",
      renderLink: routed,
      search: { label: "Search docs", shortcut: "Ctrl K", onOpen: () => undefined },
      sections: [
        {
          id: "start",
          title: "Get started",
          items: [
            { id: "intro", href: "/", label: "Introduction" },
            {
              id: "quickstart",
              href: "/quickstart",
              label: "Quickstart",
              children: [{ id: "cli", href: "/quickstart-cli", label: "CLI", active: true }],
            },
          ],
        },
      ],
    }),
  );

  it("marks the current page, among sub-pages listed under their parent", () => {
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/Quickstart<\/a><ul[^>]*><li><a[^>]*aria-current="page"[^>]*>CLI/);
  });

  it("leads with a search button that names its shortcut", () => {
    expect(html.indexOf("Search docs")).toBeLessThan(html.indexOf("Introduction"));
    expect(html).toContain("<kbd");
    expect(html).toContain("Ctrl K</kbd>");
  });
});

describe("a code card", () => {
  it("mutes comment lines only, and its copy button names the action", () => {
    const html = renderStatic(
      h(SiteCodeCard, {
        code: "# Linux\ncurl -fsSL https://penguin.ooo/install.sh | sh",
        copy: { label: "Copy", announcement: "Copied" },
      }),
    );
    expect(html.match(/data-comment="true"/g)).toHaveLength(1);
    expect(html).toMatch(/data-comment="true"[^>]*># Linux</);
    expect(html).toMatch(/<button[^>]*>.*<span>Copy<\/span><\/button>/);
  });
});

describe("the site bar", () => {
  const labels: SiteNavLabels = {
    home: "Home",
    blog: "Blog",
    download: "Download",
    plugins: "Plugins",
    benchmarks: "Benchmarks",
    leaderboards: "Leaderboards",
    rfcs: "RFCs",
    amsp: "AMSP",
    rsiApi: "RSI API",
    docs: "Docs",
    gallery: "Theme Packs",
    more: "More",
    github: "GitHub",
    openMenu: "Open menu",
    closeMenu: "Close menu",
  };

  const barAt = (pathname: string, mobile = false) =>
    renderStatic(
      h(SiteNavLinks, {
        links: siteNavLinks({ siteRoot: "/", labels, current: landingPageAt(pathname) }),
        mobile,
      }),
    );
  const anchorsAt = (pathname: string, mobile = false) =>
    [...barAt(pathname, mobile).matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, text]) => ({
      text,
      current: attrs!.includes('aria-current="page"'),
    }));
  /** The "More" trigger in the row, as `<button …>More`. */
  const moreTriggerAt = (pathname: string) => /<button [^>]*>More/.exec(barAt(pathname))?.[0];
  const currentAt = (pathname: string) =>
    anchorsAt(pathname)
      .filter((anchor) => anchor.current)
      .map((anchor) => anchor.text);

  it("lists the row's pages in order, ends it in a closed More menu, and marks /download/", () => {
    expect(anchorsAt("/download/").map((anchor) => anchor.text)).toEqual([
      "Home",
      "Blog",
      "Download",
      "Plugins",
      "Benchmarks",
      "Leaderboards",
      "Docs",
    ]);
    expect(moreTriggerAt("/download/")).toContain('aria-expanded="false"');
    expect(moreTriggerAt("/download/")).not.toContain("data-current");
    expect(currentAt("/download/")).toEqual(["Download"]);
  });

  it("marks More as current on the AMSP page, and AMSP inside it in the phone menu", () => {
    expect(moreTriggerAt("/amsp")).toContain("data-current");
    expect(currentAt("/amsp")).toEqual([]);
    const group =
      /<div role="group" aria-labelledby="([^"]+)"[^>]*><span id="\1"[^>]*>More<\/span>(.*?)<\/div>/.exec(
        barAt("/amsp", true),
      );
    expect(group).not.toBeNull();
    expect(
      [...group![2]!.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, text]) => [
        text,
        attrs!.includes('aria-current="page"'),
      ]),
    ).toEqual([
      ["RFCs", false],
      ["AMSP", true],
      ["RSI API", false],
      ["Theme Packs", false],
    ]);
  });

  it("marks More as current on the RSI API page, and RSI API inside it in the phone menu", () => {
    expect(moreTriggerAt("/rsi-api")).toContain("data-current");
    expect(currentAt("/rsi-api")).toEqual([]);
    const group =
      /<div role="group" aria-labelledby="([^"]+)"[^>]*><span id="\1"[^>]*>More<\/span>(.*?)<\/div>/.exec(
        barAt("/rsi-api", true),
      );
    expect(group).not.toBeNull();
    expect(
      [...group![2]!.matchAll(/<a ([^>]*)>([^<]*)<\/a>/g)].map(([, attrs, text]) => [
        text,
        attrs!.includes('aria-current="page"'),
      ]),
    ).toEqual([
      ["RFCs", false],
      ["AMSP", false],
      ["RSI API", true],
      ["Theme Packs", false],
    ]);
  });

  it("marks a list page as current on its detail pages, and nothing on a lookalike path", () => {
    expect(currentAt("/plugins/goal/")).toEqual(["Plugins"]);
    expect(currentAt("/leaderboards")).toEqual(["Leaderboards"]);
    expect(currentAt("/benchmarks-old")).toEqual([]);
  });
});

describe("the data pages' controls", () => {
  it("renders a back link through the host's router, named as going back", () => {
    const html = renderStatic(
      h(SiteBackLink, {
        href: "/plugins?q=x",
        label: "Back to Plugins",
        render: routed,
        children: "Plugins",
      }),
    );
    expect(html).toContain('href="/base/plugins?q=x"');
    expect(html).toContain("data-routed");
    expect(html).toContain('aria-label="Back to Plugins"');
    expect(html).toMatch(/>Plugins<\/a>$/);
  });

  it.each([
    ["tablist", "aria-selected"],
    ["radiogroup", "aria-checked"],
  ] as const)("marks only the current option of a %s switch", (role, state) => {
    const html = renderStatic(
      h(SiteSegmented, {
        role,
        label: "Views",
        options: [
          { id: "table", label: "Table" },
          { id: "pareto", label: "Pareto" },
          { id: "waffle", label: "Waffle" },
        ],
        value: "pareto",
        onChange: () => undefined,
      }),
    );
    expect(html.match(new RegExp(`${state}="true"`, "g"))).toHaveLength(1);
    expect(html.match(new RegExp(`${state}="false"`, "g"))).toHaveLength(2);
    expect(html).toMatch(new RegExp(`${state}="true"[^>]*>Pareto<`));
  });

  it("keeps a menu button the view does not use in place, greyed out and closed, saying why", () => {
    const html = renderStatic(
      h(SiteMenuButton, {
        label: "Columns",
        icon: h("svg"),
        disabled: true,
        hint: "Columns apply to the table",
        count: 2,
        children: h(SiteMenuCheck, {
          checked: true,
          onChange: () => undefined,
          children: "Cost",
        }),
      }),
    );
    expect(html).toContain('aria-label="Columns"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('title="Columns apply to the table"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Cost");
    expect(html).not.toContain(">2<");
  });
});
