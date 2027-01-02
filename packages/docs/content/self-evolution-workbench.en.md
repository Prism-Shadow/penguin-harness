---
title: Self-Evolution Workbench
description: Create Benchmarks, score agents on them, and improve agents against those scores in the default agent's Self-Evolution Workbench.
---

The Self-Evolution Workbench is where you measure and improve agents. It is a workbench of the default agent, `default_agent`, installed from the built-in plugin `rsi-workbench` (`@penguinharness/rsi-workbench`), and it opens in the App Center's window like any other app. A **Benchmark** is a set of cases, each with a task statement and a private scoring rubric. Benchmarks belong to the agent the workbench is installed on, and one Benchmark can score any agent in the Project.

- To build a Benchmark, see [Create a Benchmark with AI](#create-a-benchmark-with-ai) or [Create a Benchmark manually](#create-a-benchmark-manually).
- To bring in a Benchmark from a repository folder or a zip, or to download one, see [Import a Benchmark](#import-a-benchmark) and [Export a Benchmark](#export-a-benchmark).
- To read the cases, the score chart and past evaluations, see [Read a Benchmark](#read-a-benchmark).
- To score an agent, see [Evaluate an agent](#evaluate-an-agent).
- To improve an agent against its scores, see [Optimize an agent](#optimize-an-agent).
- To change the questions or clean up, see [Replace a Benchmark](#replace-a-benchmark) and [Delete a Benchmark](#delete-a-benchmark).

For how evaluation and optimization work behind these pages, see [Self-Improvement](/self-improvement).

## Open the Self-Evolution Workbench

In **App Center**, select **Self-Evolution Workbench**. It opens in the app window over the grid, which you minimize, open full screen and close as for any other app, and while it is open the sidebar's **Apps** group lists it. The window's address is `/apps?app=default_agent/benchmark`; `at` in it carries the place inside the workbench. The page lists the workbench's Benchmarks as cards.

Old addresses, `/benchmark` and `/benchmark/<id>` with their query, open the same place in the window: the default agent's workbench, else another agent's in the Project that has one, also when it was taken out of the App Center. When no agent has it, the App Center opens with **Install on the default Agent**.

Like any workbench, it can be taken off the App Center, turned off or removed on the default agent's [Workbenches](/agents#workbenches) sub-page, and installed on another agent from the plugin library; see [Install a plugin on an agent](/skills#install-a-plugin-on-an-agent).

Under the title, three numbered step cards outline the loop: **Create**, **Evaluate** and **Optimize**. Each says where to do that step: with the create buttons at the top right, or with **Use** on a Benchmark followed by the matching tab; the **Optimize** card adds that another self-evolution algorithm can be picked. At the top right are **Import benchmark**, **Create with AI** and **Create manually**, for every member of the Project; see [Import a Benchmark](#import-a-benchmark).

Each Benchmark card shows:

- the title, the directory name and the description;
- the number of cases and the runs per case;
- when the Benchmark was last evaluated, and the agents it has tested;
- a sparkline of its scores, and the newest score with its change from the previous evaluation under the same [label](#score-chart).

A card's actions are **Use**, **View** and a delete icon. Selecting the card itself does the same as **View**.

To narrow the list, type in the search box; it matches titles, descriptions and tested agents. A place that carries `?agentId=<agent>`, such as an old `/benchmark?agentId=<agent>` link, lists only the Benchmarks that have evaluated that agent; select **Show all** to see every Benchmark again.

Under the cards, **Create and import tasks** lists the three newest create and import tasks started here; see [Tasks](#tasks).

### Whose Benchmarks these are

Every agent that has the workbench has its own Benchmarks, kept in that workbench's data folder: `agents/<agent>/app/data/benchmark/` in the Project, `agents/default_agent/app/data/benchmark/` for the default agent's.

- Removing the workbench deletes its Benchmarks; turning it off keeps them.
- Exporting the agent with **Workbenches** › **With their data** carries them, their evaluation records and `.jobs/` run results included, and an import that replaces the agent with such a package replaces them. See [Export and import an agent](/agents#export-and-import-an-agent).
- Installed on another agent, the workbench starts with Benchmarks of its own, seeded on its first load; it does not see the default agent's.
- Any member of the Project can create, import, overwrite and delete Benchmarks.

An admin also sees the Benchmarks of the same agent's workbench on each connected machine, merged into the list by id. A copy that only a machine holds is marked `[SSH: <machine>]`. It can be read but not deleted from here, and tasks start only on this server. A machine that has not upgraded yet is read at its older routes.

### Benchmarks that are not ready

A Benchmark that is not finished is masked. Its card is dimmed under a notice, **Use** and **View** are disabled, and its page shows the same notice in place of the cases and the chart. Only the delete icon still works.

- **Being built**: AI is still writing the cases and calibrating their difficulty. The Benchmark opens once that is done.
- **Creation failed**: the difficulty calibration never finished. Delete the Benchmark and create it again.

### The example Benchmark

The workbench comes with `example-benchmark`, whose sample evaluations test `default_agent`, so the page has data from the start. It is written the first time the workbench loads: if you delete it, it stays deleted.

The example and the built-in Benchmarks are written once each. When an update of the workbench ships a Benchmark that is new, it is written on the next load; a later version of one you already have is not written over yours. Its card offers the update instead (the refresh icon, which names the version). Updating replaces the Benchmark with the new version and deletes its evaluation records, so the confirm asks first, and a Benchmark that is still being evaluated cannot be updated until the evaluation ends.

### Built-in Benchmarks

The workbench also comes with Benchmarks built from public evaluation sets: **PenguinHarness Benchmark Sec A** to **Sec E**, each a subset chosen to run on CPU-only Docker, and a Train/Test package pair for each of the six **GDPEVO Essential** scenarios. Each one's description names the original benchmark:

| Benchmark | Original benchmark: what it measures |
| --- | --- |
| `penguinharness-benchmark-sec-a` | rag-bench-essential (Data Analysis Bench): analysis over reports, spreadsheets, document libraries, survey microdata and a SQL database |
| `penguinharness-benchmark-sec-b` | DeepSWE v1.1: features and fixes in real open-source repositories |
| `penguinharness-benchmark-sec-c` | AutomationBench: business workflows across simulated SaaS apps |
| `penguinharness-benchmark-sec-d` | Terminal-Bench-Science 0.1: research-grade scientific computing |
| `penguinharness-benchmark-sec-e` | Terminal-Bench 4.0: hard, realistic tasks done in a terminal |
| `penguinharness-benchmark-gdpevo-essential-<scenario>-train` | GDPEVO Essential: five training questions in one business scenario, displayed as five Cases and completed in one continuous Agent Session and container |
| `penguinharness-benchmark-gdpevo-essential-<scenario>-test` | GDPEVO Essential: five held-out questions in the matching scenario, each evaluated independently |

GDPEVO Essential measures self-evolution within each scenario: train on its five Train Cases, freeze the learned Agent State, then evaluate it on the paired Test package. Launch the shared training task once, keep its Session and container between questions, and count its usage once. The Case statements give the launch instructions and the mapping to each question’s score. Test questions use separate containers and Sessions. GDPevo's answers are public, so during a GDPevo task the agent can reach only the model provider's API host, not the internet.

The tasks run in Docker through [Harbor](https://github.com/harbor-framework/harbor). The task files are not part of PenguinHarness: each Benchmark's tasks are in the public repository its manifest's `data_url` names, such as [Prism-Shadow/data-analysis-bench](https://github.com/Prism-Shadow/data-analysis-bench) for Sec A, which also holds the rules for running them. The adapter that runs PenguinHarness inside a task is shared by all of them, in [Prism-Shadow/penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark). A case's statement holds a short description of the task and links its folder, the run rules and the adapter, each at a pinned commit, and gives the command that starts the task. The task's own verifier decides the score: a pass scores 100 and a fail 0, and a grader that scores a partly correct answer, as GDPevo's does, gives the fraction it gets right.

**Before you evaluate**

- The machine the evaluator agent runs on has Docker with Compose v2 and [uv](https://docs.astral.sh/uv/), and can reach GitHub, Docker Hub, nodejs.org, the npm registry and the model provider.
- The model the tested agent runs on, the one set in **Tested agent's model**, has its API key saved on the **Models** page. The evaluation copies that one model entry into each task container; it needs no Vault entry.
- The evaluator agent's `agent-evaluation` Skill is the one the `rsi-workbench` plugin ships, version 2026.11.26.1 or later: it keeps the repository checkouts in the workbench's cache folder and runs the shared adapter the statements link. An agent that has an older copy, from the former `agent-evaluation` plugin, keeps it until you update it on the **Plugins** page.

Evaluate them like any other Benchmark; see [Evaluate an agent](#evaluate-an-agent). The evaluator agent's `agent-evaluation` Skill recognizes such a case from its statement and follows the repository's rules: the evaluation fetches the repository once, at the statement's commit, then runs one Harbor trial per independent Case and run. Every trial takes a Docker network of its own, and a host has only a limited supply, so trials run four at a time unless you name another limit (eight at most), for example in the evaluation's **Note**; evaluations that share a machine divide its limit. The next trial starts as soon as one finishes, not batch by batch. The evaluation also builds an install bundle of Node.js and the PenguinHarness CLI once per checkout, and each trial unpacks it instead of installing both in its container, which saves about two minutes per trial; when the bundle cannot be built, the containers install from the network. The tested agent runs inside the task's container with its own Agent State, and a trial takes from a few minutes to about an hour, image builds included. The checkouts are kept in the workbench's cache folder, `app/cache/benchmark/harbor/` beside its data folder, shared by its Benchmarks and fetched again when missing. Each trial's files, the agent's Traces and the verifier's output, stay under the Benchmark's `.jobs/` directory. Its run is recorded under the Session id `harbor:<trial name>`, which the evaluation dialog lets you copy.

What a run of Sec A to Sec E costs and how PenguinHarness scores on those tasks — accuracy over three attempts, cost, tokens and time — is measured in the repository's [results/v0.2.13](https://github.com/Prism-Shadow/penguin-harness-benchmark/blob/main/results/v0.2.13/README.md). Those task sets were calibrated on the model measured there, so the scores describe those tasks, not the full upstream benchmarks.

They ship with no evaluations. Like the example, they are written the first time the workbench loads and never again: if you delete one, it stays deleted. A Project upgraded from an earlier release keeps the Benchmarks it had and gets none it lacked (see [After an upgrade](#after-an-upgrade)). To add a missing one, import it from its package folder (see [Import a Benchmark](#import-a-benchmark)).

## Start a task

**Create with AI**, **Import with an agent**, **Evaluate**, **Optimize** and **Ask AI** are forms that hand the work to an agent. Each ends in **Start**, with **Approval mode** above the folded **Full prompt**.

- **Approval mode** sets how the tool calls of the task's conversation are approved: one of the four modes a new chat offers (see [Start a conversation](/chat#start-a-conversation)), **Approve everything** unless you pick another. A step the command policy asks about still waits for approval.
- **Start** starts the task at once, as you: it opens a new conversation on the agent that does the work and sends the request, with the Skills it needs selected. The conversation is yours, as if you had sent it: it appears in your sidebar with its approval badge and its completion notification. A line at the top of the page confirms the start, with **Open chat**.
- When that agent lacks a Skill the task cannot do without, nothing starts. The form names the Skill and offers **Install**, which installs the plugin that ships it on that agent; then select **Start** again.
- **Full prompt** shows, read-only, the request **Start** sends, with **Copy prompt**.

### Tasks

A Benchmark's page lists the tasks started on it under **Tasks**. Each row shows the task's kind, its conversation's title, and where it stands: **Running**, **Waiting for approval** (point at it to see how many steps wait) or **Done**. **Open chat** minimizes the window and opens that conversation. The list page's **Create and import tasks** shows the three newest create and import tasks, which belong to no Benchmark.

Only conversations you can open are listed, and the states are read while the page is visible. A conversation has no failed state, so a task that failed shows as **Done**: open its conversation to see how it ended.

## Create a Benchmark with AI

AI writes the cases for an agent, trial-runs each case to calibrate its difficulty, and records the agent's first score, the baseline.

1. At the top right of the workbench, select **Create with AI**.
2. In the **Create a Benchmark with AI** dialog, choose a **Test Agent**: the agent the cases are written for. Its scores are recorded under it.
3. Describe the capability and the scenarios to test, or start from one of the examples under **Try an example**.
4. Optional: change **Approval mode**.
5. Select **Start**. The task starts in a new conversation, with the `benchmark-design` and `agent-evaluation` Skills selected.

The dialog's "Done by … in a new conversation" line names the agent that does the writing: the Project's default agent, not the Test Agent.

The Builder runs the Test Agent on the model of this new conversation, for the trial runs and for the baseline. Evaluations started later from the **Evaluate** tab run it on the model set in **Tested agent's model**, which is preset to the model of the agent's latest evaluation, and the chart gives each model its own line. To keep later scores on the baseline's line, keep that preset.

While the cases are being written, the Benchmark's card shows **Being built**. The Benchmark opens once the baseline is recorded. If calibration fails, the card shows **Creation failed**; delete the Benchmark and create it again.

## Create a Benchmark manually

1. At the top right of the workbench, select **Create manually**.
2. In the **Create a Benchmark manually** form, fill in **Title**, **Benchmark id** and **Description**. The id is also the directory name: letters, digits, `_` and `-` only. It follows the title as you type, in kebab-case and clear of the ids the workbench already has, until you edit it yourself; no model is asked.
3. Set **Runs per case**, an integer from 1 to 1000. Evaluations and optimizations run every case this many times by default and average the results.
4. For each case, fill in **Directory suffix**, **Case title**, **Statement** and **Scoring rubric**. The statement goes to the agent under test. The rubric lists observable scoring items that total 100 points, and never reaches the agent under test. Select **Add case** to add another case.
5. Select **Create Benchmark**. The Benchmark's page opens.

You do not choose an agent: the Benchmark belongs to the workbench, and each evaluation records the agent it tested. A manual Benchmark is published at once but has no baseline yet; [evaluate an agent](#evaluate-an-agent) on it to take one.

## Import a Benchmark

A Benchmark can also come in as a **package**: its `benchmark_config.toml` and its cases, without anyone's scores. Any member of the Project can import one.

1. At the top right of the workbench, select **Import benchmark**.
2. Take one of the dialog's two ways:
   - **Import with an agent.** Paste a repository folder link, local path or description into **Benchmark source**, or choose one of the four examples from [Prism-Shadow/penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark). Optionally change **Approval mode**, then select **Start**. Expand **Full prompt** to preview or copy the request in the dialog.
   - **Upload zip.** Select **Choose zip file** and pick an exported Benchmark package, or a zip with `benchmark_config.toml` and the `CASE-*` folders at its root or inside one top-level folder.
3. If a Benchmark with the same id already exists, a confirmation asks before overwriting. Overwriting replaces all of its files and deletes its evaluation records and run results, and cannot be undone. While an evaluation of that Benchmark still has a trial running under its `.jobs` folder, the overwrite is refused, because the evaluation would go on writing into the new copy: wait for it to end, then import again.

The agent, the Project's default agent, resolves the link to a fixed commit, fetches that package into a temporary directory and reads its files. It copies `benchmark_config.toml` and the `CASE-*` folders directly into the Benchmark's folder the prompt names, in this workbench's data folder (`<app_data_dir>/agents/default_agent/app/data/benchmark/<id>/` for the default agent's), records the source in `[origin]`, and creates `scoreboard.yaml` containing `evaluations: []`. It asks before replacing an existing directory and does not replace one while an evaluation is running. You can also copy these files yourself; the workbench reads them from disk.

A package carries no scores: an imported Benchmark starts without evaluations, so [evaluate an agent](#evaluate-an-agent) on it first. An upload is refused, with the reason, when the zip is not a package:

- it holds a `scoreboard.yaml`, a `.jobs` folder or another entry starting with `.`, or anything at the top level besides `benchmark_config.toml` and the `CASE-*` folders;
- it holds a symbolic link, a name with a control character in it, or two names that differ only in letter case;
- its `status` is not `published`, or a case lacks `statement/README.md` or `rubric/README.md`;
- its top-level folder is named differently from the manifest's `id`, or, with the manifest at the zip's root, the manifest names no `id`;
- its manifest goes past what the create form allows: a title over 200 characters, a description over 2,000, or more than 1,000 runs;
- it is larger than 14 MB, or unpacks to more than 5 MB in one file or 20 MB in all.

> [!NOTE]
> Import Benchmarks only from sources you trust. A package is text that the evaluator and the agent under test read; nothing in it runs on its own.

## Export a Benchmark

1. Open the Benchmark's page.
2. In the header, beside the directory path, select the **Export** icon.

The download, `<benchmark>-v<version>.zip` (`<benchmark>.zip` for a Benchmark without a version), is the Benchmark's package: `benchmark_config.toml` as it is on disk, its origin included, and every case. It leaves out the scoreboard, the `.jobs` folder, other entries starting with `.` and symbolic links, so it can be imported again, into this workbench, another agent's or another server's. Only a published Benchmark has a package: one that is being built, whose creation failed, or whose manifest can't be read shows no **Export**.

## Read a Benchmark

Select a Benchmark card, or **View**, to open the Benchmark's page. **Back to list** returns to the list.

The header shows the Benchmark's folder in the Project, `agents/default_agent/app/data/benchmark/<benchmark>` for the default agent's workbench, beside the title, with a **Copy directory path** button that copies its absolute path and, for a published Benchmark, an **Export** button, then the Benchmark's version when its manifest has one (for example `v0.1.2`) and its own **Use** button. A Benchmark an agent imported from a repository folder also links that folder under **Source**. Under the detail, **Tasks** lists the tasks started on this Benchmark; see [Tasks](#tasks).

### Cases

**Cases** lists the Benchmark's cases. Select **View details** on a case to open it.

The case dialog shows the case's files in the same file browser as the plugin details: a file tree on the left, listed level by level, and a read-only preview on the right. The tree has two top-level folders:

- **Task materials**: what the agent under test works from.
- **Scoring rubric**: what the evaluator scores against. This folder is marked **Hidden from Target Agent**.

A diagram in a case's README shows as its source, in a code block.

### Score chart

The **Score over time** chart plots each evaluation's score over time, with one line per **label**. A label combines the tested agent, the model ID and the thinking level, so only comparable scores share a line. A record without a label falls into a grey **Unlabeled** series.

The Agent State version is deliberately left out of the label. Successive versions of one agent on the same model and thinking level stay on one line, which is where an improvement becomes visible. Hover over a point to see the version it tested.

### Evaluations

The **Evaluations** table lists the Benchmark's evaluations, newest first. Its columns are **Time**, **Tested agent**, **Version**, **Model ID**, **Thinking level**, **Score**, **Cost** and **Duration**. A Benchmark with no evaluations shows **No evaluations yet** instead.

Select a row to open that evaluation in a dialog. The dialog shows:

- the label, with the tested agent and its version;
- the score, cost and duration;
- the evaluation's summary, with its title and body shown separately;
- a per-case table whose rows expand to every run's raw result and the Session it ran in.

Select a case in that table to open the case dialog on top.

## Ask AI about a case or an evaluation

The case dialog and the evaluation dialog both end with **Ask AI**. It opens a form with a question already filled in, and example questions you can switch to. The default question is also the first example, so you can bring it back after trying another.

In the case dialog, the examples are:

- **Explain what this case tests and what a strong answer looks like** (the default)
- **What does the rubric reward?**
- **Why did a run score low here?**
- **How could the statement be clearer?**

In the evaluation dialog, the examples are:

- **Explain this evaluation's result** (the default)
- **Why is the score low?**
- **Which cases are weakest, and what should change?**
- **What changed against the previous evaluation?**

A fixed ending passes along the facts on screen:

- For a case: the paths of its `statement/README.md` and `rubric/README.md`, and how the latest evaluation's runs scored it.
- For an evaluation: the Benchmark id and directory, the time, the label, the version, the evaluation runtime, the total and per-case scores, every run's Session id, and the summary.

The Project's default agent is asked to read those files and Traces and explain what it finds. It only reads and analyzes, and changes neither the Benchmark nor the tested agent. Select **Start**.

## Evaluate an agent

An evaluation runs an agent on every case of a Benchmark and adds one labelled score to the Benchmark's scoreboard.

1. On a Benchmark card, or in a Benchmark page's header, select **Use**. The dialog opens on the **Evaluate** tab.
2. In **Tested agent**, choose the agent to evaluate. It defaults to the agent of the newest evaluation.
3. In **Tested agent's model**, choose the model the tested agent runs on. It is preset to the model of that agent's latest evaluation on this Benchmark, or to the Project's default model when it has none.
4. In **Evaluator agent**, choose the agent that runs and scores the evaluation. It needs the `agent-evaluation` Skill; the dialog warns you when that Skill is missing, and **Start** offers to install it.
5. Optional: change **Model of the evaluation conversation** (preset to the Project's default model), **Runs per case** (preset to the Benchmark's configured count) or **Approval mode**, and add a **Note**.
6. Select **Start**.

The two models are separate. The evaluation conversation's model fans out the runs, scores them and writes the record. The tested agent runs on **Tested agent's model**, which the prompt names, so **Model of the evaluation conversation** changes only the conversation's. The tested agent's thinking level is the one it is configured with; the dialog does not change it.

The evaluation conversation is an ordinary conversation of yours. Every Test Session it starts is a CLI Session, archived by rule: it is listed under [Settings › Archived chats](/settings#archived-chats), and unarchiving it there keeps it in the sidebar. The finished evaluation becomes the newest row of the Benchmark's **Evaluations** table.

## Optimize an agent

Optimization improves an agent with a self-evolution algorithm, the **Method**. The default method holds about half of the cases back, improves the agent on the others, first with those cases and their right answers and then with changes of its own, and keeps a new version only when it is better on the held-back cases too ([how it decides](/self-improvement#optimizing-an-agent)). The other methods each run the RSI toolkit of the same name; see [RSI toolkits](/self-improvement#rsi-toolkits).

**Before you begin**

- For the default method, the agent has a complete evaluation on this Benchmark. A Benchmark created with AI has one for its Test Agent; otherwise, [evaluate the agent](#evaluate-an-agent) first. The other methods measure the agent's starting score themselves.

1. On a Benchmark card, or in a Benchmark page's header, select **Use**, then the **Optimize** tab.
2. In **Method**, choose a toolkit. The list is read from the plugin library each time the dialog opens: every toolkit in its **Agent Self-Evolution** category, with `default-rsi-toolkit` (Default, trial → reflect → improve) first, so a toolkit an admin installs on the **Plugins** page shows up the next time you open the dialog. The hint under the field is the toolkit's own short description. When the library has no toolkit, the field says so and the tab optimizes with Default.
3. In **Tested agent**, choose the agent to improve, and in **Tested agent's model**, the model it runs on (preset as on the **Evaluate** tab).
4. In **Optimizer agent**, choose the agent that does the work. It needs the method's Skill: `agent-optimization` for Default, otherwise the toolkit's own Skill — the one named like its plugin (`opro-rsi-toolkit`, `ape-rsi-toolkit`, `ace-rsi-toolkit`, `awm-rsi-toolkit`, `skilladam-rsi-toolkit`, `skillopt-rsi-toolkit`, `openskill-rsi-toolkit` or `trace-rsi-toolkit`); for a toolkit without one, the Skill its quick start preselects, or its only Skill. The dialog warns you when that Skill is missing, and **Start** offers to install the toolkit.
5. With Default, set **Runs per case** (3 by default: fewer hardly tell a gain from luck), **Round limit** (3 by default) and **Target score**, the practice score at which no further change is tried (100 by default). A line under them names the most runs these settings allow and about what they cost at the list prices of the two models. With any other method, set **Test-set repetitions** (3 by default): how many complete times each State the method reports, the baseline and the final one, is tested on its test set.
6. Optional: change **Model of the optimizer's conversation** (preset to the Project's default model) or **Approval mode**, and describe a **Focus**.
7. Select **Start**.

With Default, the conversation ends with a report: the score on the held-back cases before and after, or that no better version was found, in which case the agent is as it was. The Benchmark's page lists every such run under **Optimizations**, with how often a lead like it comes by luck. These scores are no part of the chart; to put the new version on it, [evaluate](#evaluate-an-agent) the agent.

With any other method, **Round limit** and **Target score** are hidden. The prompt hands the method's Skill the tested agent, the Benchmark, the test-set repetitions and the tested agent's model, and leaves the rest to that Skill: which data the method trains and tests on (a toolkit that learns on a Train/Test pair, such as SkillOpt, finds the pair from the Benchmark you opened), its budget, how it measures and what it records. Anything you write in **Focus** comes before that and takes precedence.

> [!WARNING]
> A check needs at least ten held-back answers: about 20 cases, or cases that each ask many separate questions. With fewer, the default method still improves the agent, but its report says that nothing was checked and that the score comes from the cases it practised on.

## Replace a Benchmark

A Benchmark's cases are frozen once it exists. Neither the workbench nor its routes can edit a statement or a rubric: changing the questions would make the scores already on the scoreboard incomparable. The calibration AI does while writing the cases happens before the baseline is taken, as part of creating them.

To ask different questions, create a new Benchmark and delete the old one:

1. Open a case, select **Ask AI**, choose **How could the statement be clearer?**, and select **Start**.
2. Select **Create with AI**, and describe the old Benchmark together with the suggested changes.
3. Once the new Benchmark is published, [delete the old one](#delete-a-benchmark).

## Delete a Benchmark

Any member of the Project can delete a Benchmark, from its card in the list, not from the Benchmark's page. Only this server's copy can be deleted.

1. On the Benchmark's card, select the delete icon (**Delete Benchmark**).
2. Read the confirmation: every case and evaluation record will be removed, and this cannot be undone.
3. Select **Delete**.

Let any evaluation of the Benchmark finish before you delete it. Deleting does not stop a running evaluation, which goes on writing into the Benchmark's directory: the directory comes back without a `benchmark_config.toml`, is not listed, and has to be deleted by hand.

> [!NOTE]
> Deleting `example-benchmark` or a [built-in Benchmark](#built-in-benchmarks) is final too: each one is written once, never again, not even by a later version of the workbench.

## After an upgrade

Earlier releases kept a Project's Benchmarks in the Evaluation Center, shared by the whole Project, at `agents/system_agent/app/data/benchmark/` (before November 2026, `benchmarks/`). The first start of this release moves them, once per Project:

- The Benchmarks go into the default agent's workbench data folder, `agents/default_agent/app/data/benchmark/`, and a link is left at the old folder, so paths in older conversations, Skill copies not yet updated and running evaluations still reach them. A Benchmark whose id the default agent already has stays where it was, the start logs it, and the next start tries again.
- The folder is marked as seeded, so no example or built-in Benchmark the Project lacked is added.
- The repository checkouts move into the workbench's cache folder.
- The default agent gets the workbench once if it lacks it. If you remove it afterwards, it does not come back.
- An earlier copy of the workbench, on any agent, is replaced by this plugin's when its files are unchanged, and keeps whether it is turned off, shown in the sidebar and shown in the App Center. A copy you edited is left as it is and offered as an update.

Each connected machine moves its own Benchmarks when it is upgraded.

## How it works

- **Storage.** A Benchmark is a directory of the workbench's data folder, `agents/<agent>/app/data/benchmark/<benchmark>/` in the Project, named by its Benchmark id. Its manifest is `benchmark_config.toml`, which also records a package version and where the copy came from; each case has `statement/README.md`, `rubric/README.md` and `task_config.toml`, and the scores are in `scoreboard.yaml`. The plugin's `@penguinharness/rsi-workbench/format` reads and writes both files. See [Benchmark storage](/self-improvement#benchmark-storage).
- **Who writes it.** The prompts name the Benchmark's absolute folder to the agent (`BENCHMARK_DIR`). The workbench's own agent can write there under `workspace-write`; another agent needs full access, or that folder as its Workspace.
- **Cache.** The repository checkouts of the built-in Benchmarks are in `agents/<agent>/app/cache/benchmark/harbor/`: they can be made again and are never exported.
- **Seeds.** On a load that finds no `.seeded` marker in the data folder, the workbench copies each of its seeds in, staged and then renamed into place, leaving an id that is already there alone, and then writes `.seeded`. It never seeds again. The marker travels with the data in an export.
- **Status.** `status` in `benchmark_config.toml` drives the mask: `draft` shows **Being built**, `failed` shows **Creation failed**, and `published` lifts the mask. A Benchmark whose manifest cannot be read is masked too, as **Manifest can't be read**, with the reason on the icon beside it.
- **Starting a task.** The page asks the workbench's handler for the prompt (`POST …/prompt`), checks the agent's Skills, creates a conversation on that agent with the approval mode and model (`POST /api/projects/:projectId/agents/:agentId/sessions`), sends the prompt behind a `[use_skills]` block (`POST /api/sessions/:sessionId/tasks`), and records the task with the handler (`POST …/tasks`). These are the Web App's own routes, called with your sign-in, so the conversation's source is `user`.
- **Creating with AI.** The prompt's fixed ending hands the `benchmark-design` Skill the Test Agent's id, a desired baseline score and a pilot-iteration limit, and asks for the baseline to be taken.
- **Creating manually.** The handler writes the form to disk in the layout the Skills read (`POST …/benchmarks`), with the status `published`.
- **Importing.** An upload goes to `POST …/benchmarks/archive`, which checks the zip and writes the package to `<id>/` in that folder with its `id`, the origin `zip`, the time of the import and an empty scoreboard; the version stays the package's, or stays absent. It refuses an overwrite with `409` `benchmark_busy` while `.jobs/` holds a trial without its `result.json` or a Test Agent State packed for a trial (`*.agent-state.tar.gz`), the marks of an evaluation still running. An agent imports a repository folder by copying its manifest and cases directly into the folder the prompt names, creating an empty scoreboard and recording the source as `git`; the `benchmark-design` Skill's `reference/package.md` describes the file layout.
- **Exporting.** `GET …/benchmarks/:id/archive` packs a published Benchmark's `benchmark_config.toml` and cases into a zip.
- **Evaluating.** The prompt asks for the full Case × runs matrix through self-spawned `agent-evaluation` subagents, on the provider and model it names, which need not be the conversation's own. Every result must report the same agent, model and thinking level, and exactly one labelled evaluation is appended to `scoreboard.yaml`. The tested agent and the Benchmark are left untouched.
- **Optimizing.** With Default, the prompt's fixed ending hands `agent-optimization` the tested agent, the Benchmark's id, the runs, the tested model, the target score and the round limit, but not where the Benchmark's cases are. With another method, it hands the method's Skill the tested agent, the Benchmark, the test-set repetitions and the tested model; the protocol and the budget are the Skill's. The **Method** list has one entry per plugin of the library's Agent Self-Evolution category.
- **Deleting.** The handler removes the directory whole (`DELETE …/benchmarks/:id`). Deleting a Benchmark while an evaluation is still running can leave a directory behind, because the evaluation keeps writing into it. That directory has no `benchmark_config.toml`, so it is not listed, and you can delete it by hand.
- **Routes.** The `…` above is the workbench's API, `/api/projects/:projectId/agents/:agentId/workbenches/benchmark/api`; every member of the Project may call it. See [Benchmarks](/server-api#benchmarks) in the server API.
- **Built-in Benchmarks.** Their manifests are ordinary, with the origin `builtin` and the `data_url` of their task repository; each statement names the task's folder in that repository at a pinned commit and links the repository's run rules and the shared adapter, which the `agent-evaluation` Skill and the RSI toolkits' evaluation reference follow. `agent-evaluation`'s `reference/harbor.md` adds only what PenguinHarness needs: where the checkouts live, which Agent State runs, and how a trial becomes a score.
