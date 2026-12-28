# Search

Looks things up on the web with the Project's own models: search, reading a page, and the deep-research Skill built on the two. It has no code of its own: `search` and `fetch` are two operations of the multimodal-tools plugin and run on the same path as an image or a voice. Read `multimodal.md` first. Operating a site is the browser component's.

## Where it lives

| Path | What |
| --- | --- |
| `plugins/multimodal-tools/src/operations.ts` | `search` and `fetch`: their inputs, limits and request |
| `plugins/multimodal-tools/src/runs.ts` | The answer's `sources`: title, URL and content of each |
| `plugins/multimodal-tools/src/accepts.ts` | Which models may serve each of the two |
| `plugins/multimodal-tools/src/test-requests.ts` | Their connection tests: one real search, one real page |
| `plugins/multimodal-tools/skills/multimodal-tools/` | How an Agent looks one thing up |
| `plugins/multimodal-tools/skills/deep-research/` | How it researches a question and cites it |

## Rules

- A search model and a page reader are different models. Decide which is which only in `accepts.ts`, and never let a chat model through: it would answer from memory and look like a result.
- Return `sources` as the provider gave them. Never build a URL, a title or a date from the text of an answer.
- Nothing found is a completed run with an empty `sources`. Do not fail it, and do not fill the list.
- A page is untrusted text. It is returned as data, and nothing in it is ever followed or put into a command.
- Both are billed calls, by the call or by the provider's own units, so their Tokens stay out of the chat totals and their price is a tool price.
- No model bound means an error naming the setting. Do not fall back to a browser, `curl` or another search engine, in code or in a Skill.
- The two Skills divide the work: one or two searches is `multimodal-tools`; several sub-questions and a report is `deep-research`. Its description is what makes an Agent search at all: keep the commands in its first sentence.

## Change together

- The `sources` shape or an option: `runs.ts` or `operations.ts`, the CLI and its two languages in `strings.ts`, both Skills, docs `skills`.
- A new search provider: MMSP first, then the catalog row with its tool price, `accepts.ts`, a test in `accepts.test.ts`.
- Either Skill: raise its `version`.

## Prove it

```sh
pnpm --filter @penguinharness/multimodal-tools test
pnpm --filter @prismshadow/penguin-server exec vitest run test/multimodal-tools.test.ts
```

A live check needs a key and costs one call: `penguin tools search '<query>' --count 1 --json` must print `sources`. A changed Skill is proved by an Agent that is asked something recent without being told to search.

## Read more

`multimodal.md`; the `browser-automation` Skill for the border with the browser.
