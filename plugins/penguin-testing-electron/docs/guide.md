# Penguin testing (Electron)

## When to use

You built a plugin with a page, a panel or a server module and want proof that it works in the real desktop app, not only in unit tests.

## How

Read the `penguin-testing-electron` Skill. It starts a separate desktop instance, installs the plugin there, runs your test units in it and cleans up.

## Limits

- It needs a checkout or a build of the desktop app, and Playwright. On Linux without a display it needs Xvfb; without either the cases are skipped, which is not a pass.
- The instance has its own data and its own administrator. Never point it at the user's data.

## Extend

A test unit is a class with a `run` method; ship yours in the plugin you are testing. For steps the driver has no helper for, use the Playwright page it hands you.
