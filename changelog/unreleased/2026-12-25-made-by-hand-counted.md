# One check for what the app draws by hand

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[中文版](2026-12-25-made-by-hand-counted.zh.md)

`node scripts/check-ui-rules.mjs` counts, beside the UI rules, what is drawn by hand where the component library has a part or should get one: boxes, one-off sizes and colours, classes that reach into a part or force it, a part's own size changed from outside, a frame put on a part from outside, and own components with a twin in the library. Each folder has a number for each kind, and it can only fall.

## Details

- The check starts from every file in git and names at its end what it leaves out, with the reason and the number of files. It reads code in guides and documentation pages, HTML pages kept in a script's string, the browser extension and the component kit's own site as well.
- `node scripts/check-ui-rules.mjs <file>` checks only the files given, in a few seconds: it lists each place by hand with the part to use and fails on what the file did not have where the branch began.
- A number raised by hand in `hand-limits.json` or `old-library-limits.json`, or an entry added to `baseline.json`, fails too, until a commit message says why in a line `Limits: <reason>`. The check prints each with its reason.
- `node scripts/scan-kit-use.mjs` lists all places by kind and by file, with the share of drawn elements that are parts of the library.
- A place that has to stay says why on the line above it: `ui-allow hand-size: the measured height of the row`.
- The rule for raw error messages took minutes on a file with a long text in a string. It takes a fraction of a second.
