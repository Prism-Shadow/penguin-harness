# L1 review | Host-owned reassembly

**Ready for maintainer review. Not merged.**

[**Read the code diff** · 28 files · +134 / −128](https://github.com/Prism-Shadow/penguin-harness/commit/1c29f35a0ca586bd2452104daf8a0e7006674ace) · [Acceptance tests](packages/server/test/reload-privacy.test.ts)

A plugin needs to install or remove a module. It does not need a general callback that can rewrite configuration and replace the running application. Removing an interface alone did not close that gap: the service still copied the callback onto an ordinary property.

## What changed

| Boundary | Before | After |
| --- | --- | --- |
| Module tree | Published two reassembly interfaces and a forwarding node | Keeps reassembly inside the host |
| Plugin service | Copied all dependencies onto the service | Separates the callback before assigning the remaining ports and stores it in a private field |
| Tests | Reached through a business object to trigger a reload | Capture the driver when creating their own host |

The L0 host and the generation swap algorithm are unchanged.

## Where to start

1. [Service assembly](library/plugin/src/plugin-modules-service.ts) — which ports end up on the service object?
2. [Platform creation](packages/server/src/hmr/platform.ts) — can someone holding only the platform API get the driver?
3. [Test fixture](packages/server/test/helpers.ts) — how does each test drive its own instance?

## Review results

| Check | Outcome |
| --- | --- |
| Intent | The first run passed 2 of 3 checks. A missing interface on an existing module returns `undefined` rather than throwing. With that assertion corrected, all 3 passed. Restoring the old property leak made the test fail. |
| Design | One blocking finding: a test-only global registry and an exported reload function. Both were removed. No blockers on the second pass. |
| Correctness | No blockers found in this diff. The tests cover the real service, two successive reloads and the no-write behavior after host disposal. |
| Regression | Server type check passed. All 44 tests in 11 files passed, including the 3 intent checks. |

**Still unverified:** packaged upgrades, external plugins relying on the old contract, replacing the outer shell via a separate push, and disposal overlapping a write already in progress.

## Scope

This is a review-only branch, not a buildable checkout or a merge source. It contains only the files involved in this change. Three pre-existing comments were translated identically on both sides of the comparison. The code diff retains the original paths and all reviewed hunks. Results refer to the full development checkout tested in isolation.

[Before](https://github.com/Prism-Shadow/penguin-harness/tree/b98e5ecd6bcb38460a658b14bf93bbafbd934f99) · [After](https://github.com/Prism-Shadow/penguin-harness/tree/1c29f35a0ca586bd2452104daf8a0e7006674ace)
