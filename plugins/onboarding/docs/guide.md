# Onboarding

## When to use

A fresh minimal-core installation of PenguinHarness starts with only the Onboarding workbench before the full release package set is installed.

## How

Open the Onboarding workbench in the browser when first launched. It fetches the pinned release manifest, installs the selected packages, and hands off to the full PenguinHarness server once installation finishes.

## Limits

- Onboarding only runs during initial minimal-core setup and is removed once full Harness promotion completes.
- It requires network access (or configured package mirrors) to fetch the pinned release packages.

## Extend

See the release manifest installer in `library/plugin/src/release.ts` and the minimal-core boot flow in `packages/server/test/minimal-core-boot.test.ts`.
