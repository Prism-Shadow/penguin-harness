---
category: development
still: "`true`: here it waits for the user, while on the home page it first shows itself at work"
look:
  - a table of twelve tests against six rounds is filled, with failures in red and passes in green;
  - a red cell shows what was expected, what came out and the change that put it right;
  - running again fills the table once more, cell after cell;
  - undoing a change makes tests in the last round fail, and restoring it makes them pass;
---

A test report one can work with: every test of a new bulk export against every round of changes to an old order system, each cell twenty runs.

## The app

- **The table**: twelve tests in three groups, six rounds. A cell holds twenty runs with different orders, so a test that fails only now and then shows as just that.
- **A cell** opens the first failure: what was expected, what came out, and the change that corrected it in the next round.
- **Undo a change** and the last round runs again without it: one sees which tests hold it in place.
- **Run again** repeats everything with other random orders.

The tests really run, in the page, against a small order system in TypeScript (`orders.ts`) that is there in the state of every round. The system, its orders and its customers are samples.

## The files

| File                               | What it is                                                      |
| ---------------------------------- | --------------------------------------------------------------- |
| `app.tsx`, `app.css`, `strings.ts` | the report and its words, in both languages                     |
| `orders.ts`                        | the system under test, with every correction switched on or off |
| `tests.ts`                         | the tests, the random orders and the rounds                     |

{{build}}

| The user says                                          | What to do                                                                                                                                                                 |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show the tests of our own project (换成我们项目的测试) | ask where the code is and how its tests are started. Run them as the user allows, have the handler keep each run's results, and give the table those instead of `tests.ts` |
| Write tests for our new feature (给我们的新功能写测试) | read the code, write the tests there, and run them in rounds until they pass; the report shows every round                                                                 |
| Run it every night (每天夜里自动跑一遍)                | a scheduled task in PenguinHarness that runs the tests and adds a round; it needs the user's agreement                                                                     |
| Tell me when something breaks (出错时通知我)           | needs a channel the user has connected                                                                                                                                     |
