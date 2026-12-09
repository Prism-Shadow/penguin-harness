## Summary

An agent's claims rest on files it read and pages it fetched. Each claim carries a numbered marker right after it; the marker opens the source. Code is cited by file and line, and opens there. A page is cited by its title and site. Every source is listed once under the answer, numbered as in the text.

**Use when**

- The agent states facts it took from the codebase, documents or the web.

**Don't use when**

- You list what the agent read without tying it to claims: that is the tool lines ([Tool results](/patterns/tool-results)).
- You report checks the agent ran: see [Verification](/patterns/verification).

## Components used

- [Citation](/docs/components/citation): the numbered marker and the card it opens.
- [Trace](/docs/components/trace): the folded list of sources under the answer.
- [Markdown](/docs/components/markdown): markers inside rendered answers.

## States

| State | Trigger | On screen | Ends when |
|---|---|---|---|
| Streaming | `TEXT_MESSAGE_CONTENT` with a marker | The marker appears with its number as soon as it streams | — |
| Resolved | the source is known | The marker opens a card: site or path, title, the quoted line | — |
| Source unavailable | the file changed or the page is gone | The card says so and keeps the quoted text | — |

AG-UI has no citation event: send sources with the message, or as an activity the client joins to markers by number.

## Behaviour rules

1. Put the marker right after the claim it supports, before the punctuation that ends the claim.
2. Number sources in order of first use. A source cited twice keeps its first number.
3. Cite code by path and line (`src/auth/token.ts:12`), or a range (`:12-18`). Opening it goes to that line in the editor or the file view.
4. Cite a page by its title and site (Sessions and tokens · docs.acme.dev). Never a bare URL, never “here” or “this page”.
5. The card shows the quoted line or passage the claim rests on, not only the title.
6. List every source once under the answer, folded, with the same numbers.
7. Never cite a source the agent didn't read in this session. A claim from the model's own knowledge has no marker.
8. If the file has changed since the agent read it, say so in the card and keep what it read.

## Copy

| Moment | en | zh |
|---|---|---|
| Marker read out | Source `{index}` | 来源 `{index}` |
| Source list | `{count}` sources | `{count}` 个来源 |
| File changed | This file changed after it was read. | 读取后这个文件已改动。 |
| Page gone | This page is no longer available. | 这个网页已无法访问。 |

## References

- AI Elements, [Inline Citation](https://ui.shadcn.com/docs/ai-elements/inline-citation) and [Sources](https://ui.shadcn.com/docs/ai-elements/sources): the marker and the source list.
- Shape of AI, [Citations](https://www.shapeof.ai/patterns/citations): tying claims to sources. Linked and cited only: its content is CC BY-NC-SA.
