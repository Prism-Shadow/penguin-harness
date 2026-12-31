# Make a Harness Map of a project

You are about to make one page, `harness-map/index.html`, for the project in your current folder. It answers three questions:

- **Overhead**: lines of code, disk space of data, and tokens of CLI help, Skills and the files an Agent always reads.
- **North-star metrics**: the few scenarios that matter, each with quality, cost and speed by version.
- **Checks**: the documents of every module, and mirrors for what is downloaded.

https://penguin.ooo/map/ shows the finished form. A script counts; you write what only a reader of the code can say.

## Rules

- **Never invent a number.** Counts come from the script, results from runs that took place. Leave out what was not measured; the page says "Not measured".
- **A gap is a result.** Write `null` for a document or a mirror that does not exist. Do not create documents to fill gaps.
- **Ask before you measure.** The user confirms modules, scenarios and metrics first, and agrees to every run that costs money or calls an outside service.
- **Do not commit**, and change nothing outside `harness-map/`.

## Steps

1. Download `map-kit.mjs`, beside this guide at the same address, into a temporary folder. It needs Node 22 or later and git, and sends nothing.
2. In the root of the project run `node <folder>/map-kit.mjs init`. It writes `harness-map/map.json`, with what it found.
3. Read the README, the file for Agents and the entry points of the code. Correct `cli`, `skills`, `always` and `data`, then run `measure`. It shows where the code is and what was left out; name in `leaveOut` and `count` what it judged wrongly.
4. Write the core, the layers and the modules. Run `check` and correct what it names.
5. Show the user the modules and three to five scenarios with their metrics. Ask for changes, and wait.
6. Measure the scenarios the user agreed to, and enter the runs.
7. Run `build`, and look at the page: point at some modules, and read the scenarios and the checks.
8. Report the path of the page and three findings: the largest overhead, the metrics to follow, and the most important gaps.

## Choosing the core and the modules

The **core** is the part everything else works with: the engine, the parser, the store. Name one.

A **module** is something a user or a maintainer would name, with code of its own. Choose 10 to 25, or fewer for a small project. Take what the project does ("Sync"), not kinds of files ("Utils"). Shared helpers may stay in no module. Features inside the core's own file stay with the core, since no code belongs to two; tell the user which they are.

Group the modules in at most five **layers**. Every layer has a place:

| `place` | What suits it | Room |
| --- | --- | --- |
| `top` | what extends or feeds the core | about 9 modules |
| `left` | how people or programs reach it | 7 modules |
| `inside` | what is part of the core | about 6 modules |
| `right` | what the core calls | 7 modules |
| `bottom` | what it reads, writes or manages | about 9 modules |

Leave out a layer that would be empty.

## `map.json`

Comments and trailing commas are allowed. With one language, a text is a string. With two (`"languages": ["zh", "en"]`), every text a reader sees is `{ "zh": "…", "en": "…" }`; names and paths, such as those in `documents`, stay strings. Use the language of the user, and both if the project has readers in both.

Texts have to fit, counted in letters; a Chinese character counts as two:

| Where | Longest |
| --- | --- |
| project | `name` 24, `lead` 90 |
| core | `title` 24, a step of `loop` 14 |
| layer | `title` 24, `link` 20, at `left` and `right` 7 |
| module | `line` 60, `title` 40, at `left` and `right` 26 with no word over 13 |
| scenario | `title` 34, `line` 60, metric `name` 20, `unit` 10 |
| others | plugin `title` 28, its group 20, `label` 14, `when` 16, download 26 |

```jsonc
{
  "languages": ["en"],
  "project": { "name": "linkcheck", "lead": "Finds broken links in a website", "url": "https://github.com/example/linkcheck" },
  "core": { "title": "Crawler", "loop": ["Take a page", "Read its links", "Queue them"], "code": ["src/crawler/"] },
  "layers": [
    {
      "place": "left", "title": "Entrances", "link": "sites",  // one word, on the line to the core
      "modules": [
        {
          "id": "command-line",                 // unique, lower case
          "title": "CLI",
          "line": "Checks a site from the terminal",
          "icon": "terminalWindow",             // `map-kit.mjs icons` lists the names
          "code": ["src/cli.ts"],               // files or folders; no path in two modules
          "data": [],                           // places in the data folder
          "commands": ["check", "config set"],  // without the name of the CLI
          "skills": ["skills/linkcheck/SKILL.md"],
          "documents": {
            "person": "docs/usage.md#options",  // for a person who uses it
            "developer": "AGENTS.md#cli",       // for an Agent that changes it
            "agent": null                       // for an Agent that uses it
          }
        }
      ]
    }
  ],
  "leaveOut": ["demo/"],                     // code that is not the project's own: demos, copies
  "count": ["types/index.d.ts"],             // the project's code, though `measure` left it out
  "data": { "folder": "~/.linkcheck", "when": "after one run" },
  "cli": [{ "name": "linkcheck", "run": ["node", "dist/cli.js"], "commands": ["check", "config", "config set"] }],
  "skills": ["skills/linkcheck/SKILL.md"],
  "always": ["AGENTS.md"],
  "plugins": { "title": "Reporters", "groups": [{ "title": "Built in", "plugins": [{ "title": "HTML", "code": ["src/reporters/html.ts"] }] }] },
  "repositories": [
    { "name": "linkcheck-action", "url": "https://github.com/example/linkcheck-action", "icon": "refresh",
      "relation": { "from": "linkcheck-action", "to": "linkcheck", "label": "runs" } }
  ],
  "scenarios": [
    {
      "id": "large-site",
      "title": "Check a site with 1,000 pages",
      "line": "Every broken link is found, and nothing else is reported",
      "needs": "The site in bench/site is served locally",
      "steps": [{ "do": "Run `linkcheck check http://localhost:8000`", "see": "A list with the 40 links that were broken on purpose" }],
      "cleanUp": "Stop the local server",
      "metrics": {
        "quality": { "name": "links found", "unit": "%", "better": "higher" },
        "cost": { "name": "peak memory", "unit": "MB", "better": "lower" },
        "speed": { "name": "duration", "unit": "s", "better": "lower" }
      },
      "measured": [
        { "version": "v1.2.0", "date": "2026-05-04", "runs": [{ "quality": 95, "cost": 210, "speed": 41.2 }] }
      ],
      "how": "The median of three runs on one machine, against the site in bench/site"
    }
  ],
  "downloads": [
    { "title": "Browser", "origin": "example.com/browser", "mirror": "src/browser.ts#L12", "fallback": null }
  ]
}
```

- **`core`** may have `data`, `commands` and `skills` like a module.
- **`documents`**: a path, with the `#section` that GitHub gives the heading where only a part of the file is about the module, or an address.
- **`data`**: the folder the project keeps its data in. Use a fresh one, made by one typical use, never the user's own: its file names appear on the page. Names that are ids are written `<id>`. Otherwise `null`.
- **`cli`**: only commands listed here are run, without a shell, with `--help` behind them. One that only repeats the help of the command above it counts 0. If another word prints the help, write `"help": ["-h"]`. Build the project first if its CLI needs it.
- **`plugins`**: what the project ships as plugins, adapters or integrations. Otherwise `null`.
- **`steps`**: put commands and what is typed between backticks, and the words on a button in quotation marks.
- **`downloads`**: what the project's own code or installer fetches from outside. What a package manager installs, such as the package itself from npm or PyPI, does not count. `mirror` and `fallback` name the line of code that has a mirror by default, and that switches to it when the origin fails.

## Choosing the scenarios

A north-star scenario is one a user would pay for, from the first step to the result. Choose three to five that differ.

- **Quality**: how much of the result is right. Prefer a share that needs no opinion: tests passed, items found.
- **Cost**: what one run takes, such as money, tokens, memory or bundle size.
- **Speed**: how long the user waits, or how much is done in a second.

Each has a `unit` and says which way is `better`. Use `%` for shares, written from 0 to 100, and `$` for money.

## Measuring honestly

- Write in `how` what was run, on what, and how often, so that somebody else can repeat it.
- Do every run the same way. Three runs a version tell a change from chance. Enter each run, failed ones too; the page takes the median.
- Use published numbers only if they were made this way, and name their source in `how`.
- Enter the numbers a run has. If nothing was run, leave `measured` out.

## Later

For a new version, measure the same scenarios in the same way, add an entry at the end of `measured`, and run `build` again. Use `"next"` for what is not released. Do not change older entries. If a metric has to change, make a new scenario. Every `build` counts anew.
