# Kit Checks takes fewer machines

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `scripts`, `web`

[中文版](2026-12-24-fewer-machine-minutes.zh.md)

The browser tests of the gallery and the pictures of its pages were two jobs that built the same gallery. They are now one, "Gallery and pictures", and a failure in one half still lets the other run.

On a topic branch this job runs for the commit named final, as "What the owner sees" does: with `Final: yes` in that commit's message, or when the workflow is started by hand on the branch. Every other run says in its summary that both did not run. Types, the web tests, the kit and its docs are checked on every push as before, and `ui-rewrite` and `kit/next` always run everything.

A job no longer builds the packages or the Web App when an earlier run has already built them from the same files. Such a build is kept for three days under a name computed from everything that goes into it, and a line in the job's log says which run it came from, or that the job built its own. Only builds made by a push to the same repository are used, never those of a pull request. Without one, a job builds as before.

## Details

- Of the two jobs "What the owner sees", only one with a spec that starts WebKit installs it.
- The browser test of a server that is away looks at four pages during one outage instead of taking the server away for each, with every case it had. It also fails now when a page isn't painted while it looks.
