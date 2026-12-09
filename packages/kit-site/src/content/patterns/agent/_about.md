A component page tells you how a part works. A pattern page tells you which parts to use for a job and how the flow behaves: when to ask, what to say, what happens on each event, and what to avoid.

### What a pattern page holds

The page for people shows the pattern first and keeps the rest short (DESIGN.md §Voice R13). Its Markdown variant adds the full rules for agents and reviewers.

| Part | On the page | In the Markdown variant |
|---|---|---|
| Title and description | A short name; the description says what it covers | The same |
| Hero | The whole pattern, rendered from the kit, with numbered parts or a state switcher | The numbered parts, as a list |
| Guidelines | At most five rules, one sentence each, each visible in the hero or a do and don't | The same |
| Do and don't | Pairs side by side, each with one caption | The captions |
| Related | Links to the components and the neighbouring patterns | The same |
| Code | One collapsed live example with its source | The source |
| Full rules | Not shown | Use when / Don't use when, Components used, States (agent pages keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events)), every behaviour rule, numbered, the copy in English and Chinese, References |

### How to apply a pattern

1. If a pattern covers the flow you are building, follow it. If two patterns seem to apply, the more specific one wins: Notifications over Surfaces for a message.
2. Check **Don't use when** first. If one of its lines matches, stop and use the pattern it points to.
3. Build only from the parts in **Components used**. If the flow needs a part the kit lacks, add the part to the kit with its own page, demo and tests; do not draw it on the page.
4. Build every state in the States table, and check each one rendered, in both languages.
5. Apply the behaviour rules in order. Where a rule says "first match wins", stop at the first rule that matches.
6. Take the copy from the Copy table. If you need a string that is not there, write it in the same voice (DESIGN.md §Voice) and in both languages.
7. When you review a screen, cite rules by page and number: "Notifications, rule 3".

### How to write a pattern page

8. Name the page in two to six Chinese characters or one to three English words; it must fit the sidebar on one line. The list of what it covers goes in the description.
9. Open on a hero built from kit components, fully rendered at load. Number its parts, or give it a small switcher between its states.
10. Keep at most five guidelines on the page, one sentence each, each one visible in the hero or a do and don't. Everything else goes in `src/content/patterns/agent/<slug>.md` and `.zh.md`.
11. Make every do and don't a static picture whose difference shows without a click, side by side with its pair, with one short caption.
12. Write each behaviour rule in the agent notes as a decision someone can check: a condition and an action.
13. Link sources in References. Pages from shapeof.ai are licensed CC BY-NC-SA: link and cite them, never copy their text or images.
