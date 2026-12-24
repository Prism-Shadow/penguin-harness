# One check for what the app draws by hand

- **Date:** 2026-12-25
- **Type:** process
- **Scope:** `ui-rules`, `scripts`

[中文版](2026-12-25-made-by-hand-counted.zh.md)

`node scripts/check-ui-rules.mjs` counts, beside the UI rules, what is drawn by hand where the component library has a part or should get one: boxes, one-off sizes and colours, classes that reach into a part or force it, a frame put on a part from outside, own components with a twin in the library, and everything that still comes from the library of before. Each folder has a number for each kind, and it can only fall.

## Details

- The check starts from every file in git and names at its end what it leaves out, with the reason and the number of files. It reads code in guides and documentation pages, HTML pages kept in a script's string, the browser extension and the component kit's own site as well.
- `node scripts/check-ui-rules.mjs <file>` checks only the files given, in a second or two: it lists each place by hand with the part to use and fails on what the last commit did not have.
- `node scripts/scan-kit-use.mjs` lists all places by kind and by file, with the share of drawn elements that are parts of the library.
- A place that has to stay says why on the line above it: `ui-allow hand-size: the measured height of the row`.
- The rule for raw error messages took minutes on a file with a long text in a string. It takes a fraction of a second.
