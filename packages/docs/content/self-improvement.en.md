---
title: Self-Improvement
description: How Skills build a Benchmark and score an agent on it, and how an optimization keeps a change only when it is also better on cases held back from the work; with every version snapshotted and every score traceable, and the RSI toolkits that run other self-evolution algorithms.
---

Self-improvement in PenguinHarness is a loop: build a Benchmark for an agent, score the agent on it, change the agent, and keep a change only when it is also better on cases held back from the work. Skills orchestrate the ordinary agent machinery: evaluations are ordinary Sessions, optimization is ordinary file editing, and every result is a file in the Project. The Self-Evolution Workbench holds the cases back, measures and decides.

Building a Benchmark and optimizing an agent run in two independent top-level Sessions, and each single evaluation is delegated through the built-in `run_subagent` tool. The top-level prompt supplies the settings for the task: the agent, the Benchmark, the capability, the scores and the rounds. The Skills own everything else: call relationships, calibration, Freeze, the result protocol, repair, rollback and reporting.

This loop is the Default RSI Toolkit; [RSI toolkits](#rsi-toolkits) covers the other self-evolution algorithms.

## Roles

| Role | Skill | Runs as | Responsibility |
| --- | --- | --- | --- |
| Builder | `agent-initialization`, then `benchmark-design` | A top-level Session | Sets up the agent, then writes and calibrates a multi-Case Benchmark and records its baseline |
| Target Agent | — | A fresh top-level Session for every run | The agent being evaluated or improved; it works only inside its own isolated Workspace |
| Evaluator | `agent-evaluation` | A leaf subagent created through `run_subagent` | Runs the Target Agent on one Case once and scores that run |
| Optimizer | `agent-optimization` | A separate top-level Session | Writes the changes to the Target Agent, from the practice half of the Benchmark |

No built-in agent is reserved for a role: each role is a Skill. The loop itself, `agent-optimization`, is the `default-rsi-toolkit` plugin (the Default RSI Toolkit); it measures through the `rsi-workbench` plugin (the Self-Evolution Workbench), which carries `benchmark-design` and `agent-evaluation`, and `agent-initialization` ships in `agent-development`. All four are preinstalled. The Web App calls the Target Agent the **Test Agent** or the **Tested agent**.

### How the roles call each other

1. The Builder dispatches the full Case × runs matrix in parallel through `run_subagent`: one Evaluator per cell, each told to use `agent-evaluation`. In an optimization the workbench does this itself, opening one conversation per cell.
2. Each Evaluator uses the Penguin CLI to launch the Target Agent once, in a fresh top-level Session and a unique Workspace under the Target Agent's `workspaces/` directory, given by its absolute path. Every Session `penguin run` creates is a CLI Session, so every Test Session is archived by rule instead of joining the agent's active conversations: the Web App lists it under [Settings › Archived chats](/settings#archived-chats), marked CLI, and unarchiving it there keeps it in the sidebar. The Evaluator's own Session is an ordinary subagent Session, opened from the Agents panel of the conversation that dispatched it.
3. When the Target Agent finishes, the Evaluator scores the run against the rubric and returns one protocol result: the score, cost, duration and Test Session id. It changes no agent or Benchmark, and never writes `scoreboard.yaml`.
4. The caller checks the complete matrix and records it: the Builder in `scoreboard.yaml`, the workbench in `optimizations.json`.

Both callers first check that each Evaluator's complete response is plain protocol YAML, and only then read its status or score. When the formatting is invalid, the same Evaluator resends its existing result; the Target Agent is not run again.

## The information barrier

A score is only meaningful while the agent under test cannot see how it is scored. Each role therefore reads a different part of a Benchmark:

| Role | Reads | Does not read |
| --- | --- | --- |
| Target Agent | A copy of the Case's `statement/` in a fresh Workspace, and its own Agent State | The rubric: it never enters that Workspace, and its path is never given |
| Evaluator | The statement, the rubric, the Target Agent's State, and the run's Workspace and Traces | Other agents, Project secrets, unrelated Workspaces or Traces |
| Optimizer | The practice cases with their rubrics and right answers, the Target Agent's conversations on them, and its State | The held-back cases, their answers, conversations and single scores, the Benchmark's folder, other agents, and Project secrets |
| Builder | The whole Benchmark, including the rubrics it writes, the Target Agent's State, and the Test Traces | The Evaluator's State, Workspace or Trace, other agents, and Project secrets |

The Evaluator keeps rubric contents, Gold answers, per-item scores and scoring rationale out of the result it returns. Before a new or changed Case is dispatched, the Builder runs a leak check: no public file may reveal Gold answers, private scoring conditions, or hints that identify the intended solution. In an optimization the workbench alone reads what comes back for a held-back case.

> [!WARNING]
> The barrier is enforced by Skill instructions and auditable Traces, not by a sandbox. No file-system sandbox, file permission or tool restriction stops an agent from reading a rubric: the Target Agent runs with `--approve allow-all`, its Workspace simply contains no rubric, and the Skills tell the other roles what they may read. Every tool call an agent makes is recorded in its Trace, so a breach can be found afterwards. Project members can also read every rubric in the Web App.

## Building a Benchmark

The first top-level Session creates the agent and its capability evaluation. The Builder follows `agent-initialization`, then `benchmark-design`, and is given the Target Agent, the capability to measure, a desired baseline score and a Pilot iteration limit.

The evaluation runtime is fixed before the first Pilot. A `(provider, model_id)` pair the user specifies takes priority; otherwise the pair is inherited from the Builder Session. The thinking level comes from the Target Agent's `model.thinking_level`, `medium` when the field is absent. Calibration always runs each Case once, so the Builder's `runs` is fixed at 1.

### Designing the Cases

The evaluation contract and the private standard must be clear and fixed. The public statement does not have to determine the Gold answer uniquely. A Benchmark may use incomplete public information, conflicting signals, and a fixed private decision standard, as long as that standard expresses a reusable policy, priority or inference boundary, and is not rewritten after seeing the run's answer.

Most points should rest on decisions or concise artifacts where the intended behavior and a plausible shortcut produce different results. Format, evidence enumeration and analysis completeness should not give a high score floor.

Before the first dispatch of every new or changed Case, the Builder reviews it:

- the statement is internally coherent;
- the rubric agrees with the current statement and the fixed private standard;
- every scoring item relies only on premises that are defined, provided, or explicitly private.

The review does not require the public materials to reproduce the private standard. Before Freeze, the Builder repeats the full review across all Cases.

### Calibrating difficulty

A **Pilot** iteration runs every Case exactly once. The Builder may write the complete initial Case set before Pilot 1, and may refine several Cases or difficulty dimensions in one later iteration.

Before each calibration dispatch, the Builder predicts three things: the result the strategy observed in the Trace will produce, the different result the desired behavior will produce, and the range of the score that is affected. Adding another public rule, exception, source or check that the model can follow directly does not by itself make a Case harder. When both strategies would still reach the same scored result, the Builder picks a different refinement.

### Freezing the baseline

The desired baseline score is a target, not a gate:

- A valid Pilot that meets it allows an early **Freeze**.
- Otherwise the Builder completes the configured number of valid Pilot iterations and freezes the lowest-scoring valid revision. Meanwhile it keeps only the current lowest valid revision and its complete result as a temporary copy.

After a final consistency review, the Builder records the selected Pilot's one-run result directly as the **Formal Baseline**, without rerunning or backfilling runs. It then removes the temporary copy and other calibration scaffolding.

Missing the desired score does not invalidate a Benchmark. The publish gate is a fixed 85: a Formal Baseline below 85 is published. `benchmark-design` reports `calibration_failed` only when no valid Pilot result can be frozen, or when every valid revision still scores 85 or above at the iteration limit.

## Optimizing an agent

Once a Benchmark is `published`, a second top-level Session improves an agent on it. No baseline is needed first. The work is divided: the Optimizer, following `agent-optimization`, writes the changes; the Self-Evolution Workbench splits the Cases, measures, decides and puts the agent back.

### Held-back cases

An agent tuned on some Cases scores higher on those Cases, whether or not it got better at the work. So the workbench holds about half of the Cases back before anything is changed. The split follows a fixed rule and is kept in the run's record; a Case once practised on is never held back in a later run. The Optimizer gets copies of the other half, the **practice cases**, with their rubrics and right answers and the agent's conversations on them. It is not told which Cases are held back or how one of them went.

### A run

1. The present version is measured on the practice cases.
2. The first Candidate is the agent with the practice cases and their right answers written into its `AGENTS.md`, or into a `past-cases` Skill when they are long. This step is skipped when the Cases have no right answer that can be written down. An agent that carries the answers would only recite them, so from here on practice scores are taken in two halves, each without its own answers.
3. Then come the Optimizer's own changes, one a round: guidance in `AGENTS.md`, a focused Skill of the agent's own, or limits in `system_config.yaml`. A change that does not lead on the practice cases is undone at once; one that does is what the next change builds on. `system_prompt`, `model.thinking_level` and the Benchmark are never changed.
4. The held-back cases are asked at most twice: for the first Candidate, and at the end for the best of the changes.

A stuck agent may search the disk and find the Benchmark's answers. A test run that shows this in its conversation is thrown away and made again; after three such tries it counts as wrong, and the report says how often it happened.

While a run is open, the agent holds whichever version is being measured. Do not edit it meanwhile: its `AGENTS.md`, Skills and `system_config.yaml` are put back at the end. A conversation you start with it then works with the version of that moment.

### What is kept

A Candidate is taken when all three hold: it leads on the practice cases, it scores higher on the held-back cases, and a lead that large comes by luck in at most 20 of 100 tries. The last figure comes from a paired sign-flip test over the answers, both versions having done the same Cases equally often. Otherwise `AGENTS.md`, `skills/` and `system_config.yaml` are put back to the byte.

The report gives the score on the held-back cases before and after, how often such a lead is luck, and what changed in the agent; or it says that no better version was found. Expect less on new cases: they usually gain less than the held-back score says. The workbench writes the report, and the Optimizer, which has not seen the held-back cases, passes it on. A practice score is never the result. The run is recorded in the Benchmark's `optimizations.json` and shown on its page; nothing is added to `scoreboard.yaml`.

### How many Cases it takes

A check needs at least ten held-back answers. That is about 20 Cases, or fewer when each asks many separate questions with their own right answers (a batch of messages to sort), since each question then counts. With fewer, the agent can still be optimized, on all Cases, and the report says that nothing was checked and that the score comes from the Cases it practised on.

More Cases make both mistakes rarer. In a simulation with 3 runs per Case and one check:

| Cases | A version 5 points worse is taken | An equal one is taken | One 10 points better is taken |
| --- | --- | --- | --- |
| 20 | 10 % | 16 % | 36 % |
| 50 | 7 % | 17 % | 52 % |
| 100 | 4 % | 17 % | 70 % |

Running again and again on the same Benchmark adds these chances up, so add new Cases between runs.

### A run that stops early

When you stop the conversation, nothing more is measured. When the conversation ends before the run does, it is reminded once, and then the workbench finishes the run itself. After a restart of the server the run is closed on the next load. Each time the agent is left at the last version taken, and the run has its report.

## RSI toolkits

RSI, recursive self-improvement, is what this page is about: an agent improves its own harness — prompts, Skills, tools and hooks — from its own measured results, while the model stays fixed. Each self-evolution algorithm ships as an **RSI toolkit**, a plugin in the library's **Agent Self-Evolution** category. The loop above is the **Default RSI Toolkit**, `default-rsi-toolkit`. Eight more toolkits implement published algorithms with declared adaptations, through one Skill named like the plugin:

- **OPRO** (`opro-rsi-toolkit`), from [Large Language Models as Optimizers](https://arxiv.org/abs/2309.03409) (Yang et al., 2023): the optimizer proposes new instructions from the history of scored instructions, every candidate is measured on the frozen Benchmark, and the best-scoring instruction is kept.
- **APE** (`ape-rsi-toolkit`), from [Large Language Models are Human-Level Prompt Engineers](https://arxiv.org/abs/2211.01910) (Zhou et al., 2022): in one non-iterative pass, the proposer induces candidate instructions from input/output demonstrations, every candidate is measured, and the best is kept.
- **ACE** (`ace-rsi-toolkit`), from [Agentic Context Engineering](https://arxiv.org/abs/2510.04618) (Zhang et al., 2025), in its sequential offline form: a Reflector reads each training Trace, a Curator folds the lessons into a playbook of rules the agent reads before every task, and the final playbook is measured on the frozen Benchmark.
- **AWM** (`awm-rsi-toolkit`), from [Agent Workflow Memory](https://arxiv.org/abs/2409.07429) (Wang et al., 2024): workflows are induced from successful trajectories into the agent's memory, online over a training stream or offline from supplied experiences, then frozen and tested on the Benchmark.
- **[SkillAdam](https://arxiv.org/abs/2609.08944)** (`skilladam-rsi-toolkit`): evolving issue tracker and adaptive Skill edit budget.
- **[SkillOpt](https://arxiv.org/abs/2605.23904)** (`skillopt-rsi-toolkit`): bounded Skill edits, score-based selection and cross-epoch reflection. Without separate validation data, reuse all or a fixed subset of Train for selection while retaining all Train examples for learning.
- **[OpenSkill](https://arxiv.org/abs/2606.06741)** (`openskill-rsi-toolkit`): external research and independent virtual tests before frozen-State evaluation.
- **TRACE** (`trace-rsi-toolkit`), from [TRACE](https://arxiv.org/abs/2608.22793) (Wu et al., 2026): the entry Skill organizes the run; its training reference is installed as a separate in-container Curator Skill. The host launches Harbor; each training Curator bootstraps and refines a modular bank from fresh Actor trajectories. Defaults are two attempts per task per batch and two evolution rounds. After training, select one validated bank by complete training mean (earliest stage breaks ties), freeze it and evaluate it against a no-Skill baseline according to the requested evaluation schedule. This checkpoint rule is an experiment adaptation; test feedback never selects a bank. The toolkit follows the published continuous-training contract and reports the mean and sample SD across complete test-repetition means. Skill routing is instruction-driven and read bodies remain in history; this does not reproduce the paper’s per-turn context replacement.

OPRO and APE each ship a small demo task: ask for it, and the Skill builds a fresh agent and a six-case Benchmark before it starts. Each Skill states the paper's default parameters and a smaller smoke budget, and never runs the paper's full budget unless you ask for it.

The toolkits depend neither on each other nor on `default-rsi-toolkit`, so any one of them runs with no other plugin installed. OPRO, APE, ACE and AWM initialize their own learning slot in the tested agent: a Skill of the agent's own that holds what the method learns (an instruction, a playbook, workflows or a modular skill bank), and one fixed line in its `AGENTS.md` telling it to read that Skill before it starts a task. The method's loop edits only what that Skill holds. Final Benchmark measurements follow the toolkit's own `references/evaluation.md` and write the existing Scoreboard schema. OPRO, APE, ACE and AWM share the generic one-cell evaluation protocol; continuous-training toolkits describe their training launch, artifact handoff and independent testing separately. Built-in Benchmark cases run by their statements' **How this case is run** section, as they do under `agent-evaluation`.

Every candidate OPRO, APE, ACE or AWM measures gets a new Agent State `version`. A version is snapshotted before the toolkit changes it, and the run ends on the version the method selects. The evaluations go into `scoreboard.yaml` under the usual label, so a Default run and an OPRO run of the same agent on the same model and thinking level share one line of the chart: each point's version tells them apart, and each evaluation's summary title names the method. In the Web App, the **Method** field of the Self-Evolution Workbench's **Optimize** tab picks the toolkit; see [Self-Evolution Workbench](/self-evolution-workbench#optimize-an-agent).

## Reproduced Benchmarks

Reproducing a published benchmark is not a toolkit's job. A reproduced Benchmark is a package in the public repository [penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark), under `packages/<id>/`, and it enters a Self-Evolution Workbench by import: ask an agent to import the package's folder, and the copy records the commit it came from (origin `git`; see [The manifest](#the-manifest)). The import procedure is the `benchmark-design` Skill's (`reference/package.md`, *Importing a package*): it pins the commit, reads every file, brings a companion train/test package along, verifies the copy and offers a one-case smoke probe before anything runs. Whatever is special about running it is written in the Benchmark itself, in each statement's **How this case is run** section and in the repository's README, never in a plugin or a Skill, so every RSI toolkit runs it the same way. The built-in Benchmarks, Sec A to Sec E and the GDPevo pairs, are reproductions of this kind, which the workbench writes into its data folder on its first load.

## Starting from the Web App

The [Self-Evolution Workbench](/self-evolution-workbench) starts the same two top-level Sessions without a hand-written prompt. Its forms write the request and, on **Start**, send it at once in a new conversation of yours, with the matching Skills selected and the approval mode the form names. The forms never choose the Target Agent's evaluation runtime. For the steps, see [Self-Evolution Workbench](/self-evolution-workbench).

## Benchmark storage

A Benchmark belongs to the Self-Evolution Workbench it is in: each agent that has the workbench keeps its own Benchmarks in that workbench's data folder, `<root>/projects/<project>/agents/<agent>/app/data/benchmark/<id>/`, the default agent's at `agents/default_agent/app/data/benchmark/`. Removing the workbench deletes them, and exporting the agent with its workbenches' data carries them. The workbench's prompts name the folder to the agent (`BENCHMARK_DIR`); a request that names none means the default agent's. Within the Project, Benchmarks and agents are peers rather than owner and owned: one Benchmark can evaluate several agents, and one agent can be evaluated by several Benchmarks. So `benchmark_config.toml` names no agent; each evaluation records the agent it tested.

Earlier releases kept a Project's Benchmarks at `agents/system_agent/app/data/benchmark/` (before November 2026, `benchmarks/`). The first start of this release moves them into the default agent's folder and leaves a link at the old one; see [After an upgrade](/self-evolution-workbench#after-an-upgrade).

```text
<project>/agents/<agent>/app/data/benchmark/<id>/
├── benchmark_config.toml       # the manifest: id, title, description, description_zh, version, status, runs (Builder runs is fixed at 1), [origin]
├── <case-id>/
│   ├── statement/              # the task given to the Target Agent
│   ├── rubric/                 # private scoring rubric, isolated from the Target Agent
│   └── task_config.toml        # task metadata and optional resource budget
├── scoreboard.yaml             # evaluation records (current format)
└── optimizations.json          # what each optimization with the default method came to
```

`rubric/` is kept apart from `statement/` on purpose: the Target Agent receives only the task statement and never the scoring rubric.

`benchmark_config.toml` is what makes a directory a Benchmark: a directory in the data folder without one is not listed. A Benchmark that has never been evaluated still has its manifest and is listed as usual. Deleting a Benchmark while an evaluation is still running leaves such a manifest-less directory behind, because the running evaluation keeps writing to its paths; it is safe to delete by hand.

### The manifest

`benchmark_config.toml` describes a Benchmark the way `package.json` describes a plugin. `@penguinharness/rsi-workbench/format` reads and writes it, and `scoreboard.yaml`:

```toml
id = "report-writing-v1"
title = "Report writing"
description = "Hard cases for the report writer"
description_zh = "给报告撰写者的难题"
version = "2026.10.09.1"
status = "published"
runs = 1

[origin]
kind = "agent"
```

| Key | Value |
| --- | --- |
| `id` | The directory name. A manifest whose `id` is another directory's is not read |
| `title`, `description` | The title (without one, the directory name stands in) and an optional description; at most 200 and 2,000 characters when the server writes them |
| `title_zh` | Optional Chinese title, preserved when importing or saving a package |
| `description_zh` | Optional: the description in Chinese, shown instead of `description` in the Chinese interface, as a plugin's `description_zh` is; same limit |
| `version` | `"x.y.z"` for Benchmark packages; existing `"YYYY.MM.DD.N"` date versions are also accepted |
| `last_update` | Package update time, in ISO 8601 format |
| `[author]` | Package author: `name`, with optional `email` and `homepage` |
| `data_url` | Optional: the http(s) link of the repository that holds the tasks' data, as the built-in Benchmarks give it |
| `references` | Optional: a list of http(s) links to the work the Benchmark draws on |
| `status` | `draft`, `published` or `failed`; see [Benchmark status](#benchmark-status) |
| `runs` | Runs per case, a positive integer, 1 when absent; at most 1,000 when the server writes it |
| `[origin]` | Where this copy came from, in `kind`: `builtin` (seeded by the workbench), `manual` (the create form), `agent` (written by `benchmark-design`), `git` (an agent imported a repository folder: `url`, the 40-character commit `ref` it resolved to, `path` and `imported_at`) or `zip` (an uploaded package: `imported_at`) |

`id`, `version` and `[origin]` are new in this release, and every one of them is optional when the file is read. A manifest written by an earlier release has none of them and is read as it is: under its directory name, unversioned, and with no origin. Nothing rewrites it, and nothing has to be done by hand. An `id`, `version` or `[origin]` that is present but out of shape makes the manifest unreadable (see [Benchmark status](#benchmark-status)). An earlier release that reads a manifest written by this one ignores the keys it does not know.

Benchmark packages use `x.y.z` versions and retain their version when imported. A locally created Benchmark starts at the day's `.1`, another revision on the same day takes the next number, and `benchmark-design` moves the version on whenever it changes a case or the status. A Benchmark's page shows its version beside the directory path.

[Community RFC-0001](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/rfcs/RFC-0001-benchmark.md) defines the metadata required for repository submissions. Existing Project manifests remain readable without the new fields.

A Benchmark's **package** is `benchmark_config.toml` and its case directories. `scoreboard.yaml`, `optimizations.json`, the `.jobs/` trials, other entries whose names start with a dot, and symlinks belong to the copy on this disk and are never part of it. Large source files stay out of a package too: a statement links them in a repository at a pinned commit, as the built-in Benchmarks' statements do. The built-in Benchmarks are also published in this format under `packages/` in the public repository Prism-Shadow/penguin-harness-benchmark.

### Benchmark status

`status` says whether the Benchmark is finished:

| Status | Set when | In the Web App |
| --- | --- | --- |
| `draft` | `benchmark-design` is still writing the cases and calibrating their difficulty | Masked: no **Use**, no detail page |
| `published` | The Formal Baseline is recorded | Usable |
| `failed` | `benchmark-design` reports `calibration_failed` | Masked as a failed creation, with a request to delete it and create it again |

A failed Benchmark cannot be used. A Benchmark created by hand, the built-in example and the built-in Benchmarks are published from the start. A manifest without the key, or with any value other than `draft` or `failed`, reads as published. A Benchmark whose manifest the server cannot use (not TOML, an `id` that is not its directory's, or a `version` or `[origin]` out of shape) still lists under its directory name, as failed: the Self-Evolution Workbench masks it and shows why, and it cannot be used until the file is fixed.

### Evaluation records

Each evaluation record in `scoreboard.yaml` is timestamped and carries:

- `agent_id`, the agent the evaluation tested. Together with `model_id` and `thinking_level`, it forms the record's **label**. The trend chart plots score against time with one series per label, and only scores under the same label are comparable. The Agent State `version` is not part of the label: successive versions of one agent on one runtime are the trend the chart exists to show, so they share a line, and each point names its version on hover. A record written before evaluations carried an agent reads as unlabelled and falls into the chart's grey series.
- The evaluation runtime: `provider`, `model_id` and `thinking_level`. For the baseline, a `(provider, model_id)` pair the user specifies takes priority; otherwise the pair is inherited from the Builder Session. An evaluation from the Self-Evolution Workbench's **Evaluate** tab uses the pair its **Tested agent's model** names, which the prompt carries. `thinking_level` is read from the Target Agent's config, not from Trace metadata.
- `summary_title` and `summary`: the round's conclusion and the hypothesis for the next one.
- Score, cost and duration averages, written by the model. Case-level values average the runs, and evaluation-level values average the Cases. Run cost keeps its recorded precision. Cost averages ignore `null` inputs and are `null` only when every contributing cost is unknown. Scores use two decimals, cost averages six, and `duration_ms` is an integer.
- Per-Case run details: each run records `score`, `cost`, `duration_ms` and `session_id`.

Every run and every Case is scored out of 100, so Scoreboard entries carry no `max_score`. The server and the Web App trust the stored averages and neither recompute nor cross-check them. Older Scoreboard formats are not migrated or backfilled.

### The example Benchmark

The workbench writes an example Benchmark, `example-benchmark`, into its data folder. Its three sample evaluations are labelled `agent_id: default_agent`, so the evaluation pages have data out of the box. The whole directory can be deleted or replaced at any time.

The example and the built-in Benchmarks travel in the workbench folder as one archive, `seeds.json.gz.b64`, and each is written into the data folder once. On every load the workbench compares the archive's seed-set version with the data folder's `.seeded` marker, which records the set it was last seeded at and every seed id it has written. When the archive is newer, each seed the marker does not list is staged under `.seeding/` and renamed into place; an id whose directory already exists is skipped and never written into; the marker is then rewritten. A seed that fails leaves the marker as it was, and the next load tries again. So a deleted seed stays deleted and a Benchmark you have is never written over, while a seed that a later version of the workbench adds still arrives. A later version of a seed you have is offered on its card instead, and applying it replaces the Benchmark and its evaluation records. The marker travels with the workbench's data in an export. A marker from before the archive (the 0.2.0 workbench's, or the upgrade migration's that moved an earlier release's Benchmarks in) reads as seeded at the 0.2.0 set, so an upgraded Project gets none of those seeds again.

## Snapshots and versions

The `version` field in `system_config.yaml` is the Agent State version. An optimization gives every Candidate the next unused number and leaves the agent at the last version taken.

When an optimization takes a new version, the starting one is kept as `<agent>/snapshots/v<version>.tar.gz`, an archive of `agent_state/` without the Vault (`.vault.toml`): secrets never enter a snapshot. A snapshot of the same version is never overwritten. A Candidate that is not taken leaves nothing behind: the original files and version are restored and the files it created are removed.

Overwriting an agent from a package (see [Export and import an agent](/agents#export-and-import-an-agent)) is for the Project owner. It replaces the parts of the Agent State the package carries (a part it leaves out keeps the agent's own), takes the `version` inside the package, and keeps the current Vault. Before it, the current State is packed afresh into a backup of its own, `<agent>/snapshots/import-backup-v<version>-<time>-<random>.tar.gz`, which never replaces an existing file and is not one of the `v<version>.tar.gz` snapshots: an older snapshot of the same version is neither reused nor overwritten. The workbench version history sits beside the Agent State, so an import leaves it as it is. Importing under a new id creates the agent with the package's state and version, and takes no backup.

A zip package may hold no links at all. A `.tar.gz` package is accepted only if `agent_state/` is a real directory and every symbolic link inside it resolves within it; a link that leaves `agent_state/` or points at nothing is rejected, and so is a package whose `system_config.yaml` cannot be read. An import stops before touching the State if the current Vault cannot be read. Should the swap fail and the previous State not be restorable, that State and the Vault stay in the import's staging directory under the agent's folder, and the server log names it.

## Auditability

- Every Evaluator run and every Test Session is an ordinary Session with a full Trace.
- Scoreboard records link back to the Test Sessions through `session_id`. See [Sessions & Traces](/sessions-and-traces).
- The Self-Evolution Workbench's pages are read-only views of these files. The trend chart shows Score only; the evaluation table shows the tested agent, the model ID and the thinking level in separate columns. See [Self-Evolution Workbench](/self-evolution-workbench).

Every score can be traced back to the run that produced it.

## Related Skills

| Skill | Plugin | Purpose |
| --- | --- | --- |
| `agent-initialization` | `agent-development` | Turn a requirement into a working agent: write its `AGENTS.md` and install the Skills it needs |
| `benchmark-design` | `rsi-workbench` | Design and calibrate a multi-Case capability Benchmark |
| `agent-evaluation` | `rsi-workbench` | Run and score one isolated Benchmark Case run |
| `agent-optimization` | `default-rsi-toolkit` | Improve an agent from Benchmark results |
| `opro-rsi-toolkit` | `opro-rsi-toolkit` | Run OPRO: optimize an instruction from its scored history |
| `ape-rsi-toolkit` | `ape-rsi-toolkit` | Run APE: induce an instruction from input/output demonstrations |
| `ace-rsi-toolkit` | `ace-rsi-toolkit` | Run ACE: evolve a playbook of rules from training Traces |
| `awm-rsi-toolkit` | `awm-rsi-toolkit` | Run AWM: induce workflows from successful trajectories |
| `skilladam-rsi-toolkit` | `skilladam-rsi-toolkit` | SkillAdam RSI Toolkit: evolve a Skill from execution feedback. |
| `skillopt-rsi-toolkit` | `skillopt-rsi-toolkit` | SkillOpt RSI Toolkit: bounded Skill edits with score-based selection. |
| `openskill-rsi-toolkit` | `openskill-rsi-toolkit` | OpenSkill RSI Toolkit: learn skills through research and virtual tests. |
| `trace-rsi-toolkit` | `trace-rsi-toolkit` | Run TRACE: evolve a skill bank from contrasting trajectories and evaluate the frozen bank |

How Skills are organized and installed is covered in [Skills](/skills).
