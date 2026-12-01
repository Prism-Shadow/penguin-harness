# Add the `/rsi-api` protocol showcase page to the landing site

- **Date:** 2026-11-29
- **Type:** feature
- **Scope:** `landing`, `ui`, `docs`, `ui-gallery`
- **PR:** [#1985](https://github.com/Prism-Shadow/penguin-harness/pull/1985)

[中文版](2026-11-29-rsi-api-landing-page.zh.md)

Added a `/rsi-api` route on the landing site covering the RSI API v1 protocol, its architecture, interactive contract reference, and adapter quickstart, and wired the route into the shared site navigation.

## Details

- Added the lazy-loaded `/rsi-api` page (`packages/landing/src/pages/rsi-api.tsx`) and static route shell metadata (`/rsi-api/` with `og-rsi-api.png` share card in `packages/landing/scripts/site-routes.mjs`).
- Built five page sections: a hero with a replayable protocol loop player (`RsiLoopPlayer`), a three-lane architecture diagram with step highlighting (`RsiArchitectureDiagram`), an interactive contract browser covering the 11 `/api/rsi/v1` methods, visibility/gap rules, `VerificationProof`, and error recovery, a two-step adapter quickstart with a copyable agent prompt (`CopyRsiPromptButton`), and further-reading links.
- Added `rsiApi` to `SITE_PAGES`, `MORE_PAGES`, `LANDING_ROUTER_PAGES`, and `SITE_NAV_COPY` in `packages/ui/src/components/site/site-nav.tsx`, added the footer entry in `packages/landing/src/components/footer.tsx`, and updated the navigation string dictionaries in `packages/docs` and `packages/ui-gallery`.
- Added unit tests for the demo fixtures, replay controller, route shell metadata, and site navigation entries (`rsi-api-demo.test.ts`, `rsi-api-replay.test.ts`, `route-shell.test.ts`, `site-components.test.ts`), and registered `rsi-api-mark.tsx` as artwork in `deslop.test.ts`.
