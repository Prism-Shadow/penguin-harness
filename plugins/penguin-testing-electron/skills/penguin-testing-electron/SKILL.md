---
name: penguin-testing-electron
description: "Drive a real harness desktop shell (Electron) end to end from the shell: launch the current checkout or a given build, set the instance up from the current harness's config and vault, install the plugin under test, run its test-unit modules inside the shell, and remove them afterwards. Use it to verify that a plugin's UI contributions and registered capabilities actually work in a real shell."
version: 2026.12.25.1
---

# Penguin testing (Electron)

`penguin-testing-electron` turns "does my plugin really work in the desktop shell" into one repeatable step: launch a real harness instance, install the plugin under test, run its test-unit modules in the shell, and put the instance back to a clean state.

## Before you start

If the user's message only invokes this skill without naming a plugin, ask which plugin to test, and stop.

This skill is for developing PenguinHarness plugins. Check two things first, and tell the user which one is missing instead of working around it:

- A PenguinHarness source checkout. The driver is imported from it, and the instance keeps its data under it.
- Playwright (`@playwright/test`) installed in that checkout.

## What it does

1. **Launch** — `_electron.launch` starts the harness desktop shell (the current checkout by default, or a given build's path), over Playwright's Electron channel. The shell's first window comes back as a standard Playwright page, so every locator and `expect` assertion works unchanged. The UI language is pinned before the first window reads it — the signed-in admin account's preference (`PUT /api/me/prefs`), "en" by default (`lang` option) — so the shell renders English whatever the host machine's locale is and selectors do not chase translations.
2. **Set up** — the instance gets its own data root and its own seeded admin, so the driver may call the instance's plugin management surface as an admin. The credential belongs to the throwaway instance only, never the user harness's.
3. **Test data** — the instance's home and browser data live at `<git root>/.data/penguin-testing-electron/penguin` and `.../chrome` by default (an alternative base can be named). The path survives across test rounds; the system does not clean it.
4. **Install and remove** — the plugin under test is installed into the running instance so its real UI and capabilities load; the test units are handed to the driver as modules and run against that real shell; after the run the plugin is removed so the instance returns to a clean state.

## Writing a test unit

A test unit is a module — a `@Component` class with a `run(context)` method, the unit the harness itself is built from. `run` receives the shell's first window as a standard Playwright page:

```ts
import { Component } from "@prismshadow/penguin-core/plugin";

@Component()
export class WindowRenders {
  async run({ window }) {
    await window.waitForLoadState("domcontentloaded");
    expect(window.isClosed()).toBe(false);
  }
}
```

The class's name is the unit's name in the results. Hand the classes to the driver — in a list, or as part of the plugin's whole module list (the driver picks out the classes that declare `run`).

## Running from test code

The driver has two tiers. The one-call tier runs the whole lifecycle; import it from the package subpath:

```ts
import { testPlugin } from "@penguinharness/penguin-testing-electron/driver";
import { WindowRenders } from "./test-unit.js";

const results = await testPlugin({
  pluginDir: "plugins/my-plugin",
  units: [WindowRenders], // or the plugin's whole module list
});
// results: [{ unit: "WindowRenders", ok: true, durationMs }, ...]
```

Inside this repository's own test suites the same import works too — the package build's `dist` subpath resolves through the workspace.

## Exploring by hand

The low-level tier holds the same steps one at a time, for the exploratory round: launch a shell once, install and remove plugins by hand across the same instance, keep the window between rounds, and close when done.

```ts
import {
  launchHarness, installPlugin, waitForActive, removePlugin, openSettings, closeHarness,
} from "@penguinharness/penguin-testing-electron/driver";

const harness = await launchHarness();          // the shell is up; harness.window is the page
const name = await installPlugin(harness, "plugins/my-plugin", { force: true });
await waitForActive(harness, name, { timeoutMs: 15_000 });
// ... drive harness.window with Playwright, remove and install others on the same shell ...

// A plugin's options are a page of Settings. The helper opens it by its address, so it works in
// both languages. Other pages: appearance, chat, keyboard, account, access, storage, server, general.
await openSettings(harness, { page: `plugins/${name}` });
const heading = harness.window.getByRole("heading", { level: 1, name: "My plugin" });

await removePlugin(harness, name);
await closeHarness(harness);
```

The driver checks a plugin package before any shell is launched (`precheckPluginPackage`, part of every install): a package without a manifest, a `main` entry or an `ifaces.json` fails in milliseconds with what to run (the build: `penguin-kit build` + bundler) instead of after a two-second launch. When a unit fails, its result carries the error's stack — the exact await, not just the message.

On Linux the shell runs headless under Xvfb; without a display the cases skip themselves instead of failing.
