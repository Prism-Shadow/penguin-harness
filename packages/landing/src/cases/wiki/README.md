---
category: productivity
still: '`true`: here it waits for the user, while on the home page it first shows itself at work'
look:
- the contents stand on the left, a page in the middle, and a question with its answer on the right;
- another question brings an answer made of sentences with numbers, and a number leads to the marked sentence on its page;
- the search finds a word and its result opens the page at that place;
---
A company's handbook as a site one can read, search and ask. Every answer names the file it comes from.

## The app

- **Contents**: the pages by topic. Each page names the file it was read from.
- **Search** over every sentence.
- **Ask**: an answer is made of sentences that stand in the documents, each with a number that leads to its place. If the documents do not cover a question, it says so instead of making something up.

The search and the answers are plain word matching in the page (`search.ts`); there is no model in it and nothing is sent anywhere. The company and its handbook are invented.

## The files

| File | What it is |
|---|---|
| `app.tsx`, `app.css`, `strings.ts` | the site and its words |
| `docs.ts` | the documents: groups, pages, sections, sentences, and the first questions |
| `search.ts` | the index: finds sentences, puts an answer together |

{{build}}

| The user says | What to do |
|---|---|
| Build it from our files | ask which folder; read the files and write `docs.ts` from them, in its shape. Keep every sentence's meaning and the name of its file; leave out what is not in the files |
| Connect our Notion or SharePoint | needs a connection the user sets up with their own account in PenguinHarness. Until then work from files they export |
| Keep it up to date | a scheduled task in PenguinHarness that reads the folder again and writes only the pages that changed; it needs the user's agreement |
| Let the Agent answer in its own words | the handler starts a Session of the Agent with the sentences found and shows its answer; every answer keeps its sources |
