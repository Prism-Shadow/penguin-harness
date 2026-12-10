# Dependencies: tar 8, hono 4.13.24 and the other open Dependabot advisories

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `deps`, `plugin`, `machine`, `agent`, `server`, `ui`
- **PR:** [#2141](https://github.com/Prism-Shadow/penguin-harness/pull/2141)

[中文版](2026-12-11-dependency-security-updates.zh.md)

Closes the repository's open Dependabot alerts but those on glob 7 (see below).

- **tar 8** (`^8.1.6`, from 7.5.22) in `server`, `library/{plugin,machine,agent}` and `plugins/agent-state-git`: the advisories fixed only in 8.x, among them the uncatchable out-of-memory crashes an async extraction hits on a deep or long symlink target (GHSA-343g-5v7x-x325, GHSA-5qxq-cgm8-6j7r, GHSA-xm6h-2993-3ch9, GHSA-7c32-79xj-j3jp), the symlink targets that escape the extraction directory, and the PAX parsing differentials. tar 8 has a new API, and the call sites moved to it:
  - The plugin tarball reader (`library/plugin/src/tarball.ts`) reads entries with `entries()` / `entriesSync()` in place of the removed `Parser` stream. Its checks are the same — paths that leave the package, collisions, links and devices skipped, the file and size caps — and a streamed extraction still settles only once every file it opened is closed. An in-memory gzip is inflated under a bound derived from the size cap, so a small gzip of zeros is refused before it fills memory.
  - What tar 8 reads differently, the reader now does too: the first zero block ends an archive, as in GNU tar and bsdtar, and an archive other tar programs would read differently (a size or path in a global PAX header, a GNU long name after a PAX header) is refused.
  - The machine install packs the HMR state with `create()` and a `WriteEntry`; the pushed-assets unpack uses `extractSync()`.
  - An Agent package imported as a tar.gz loses a symlink whose target climbs out of the package, or is thousands of directories deep: tar skips it, and the import goes on without it.
- **hono 4.13.24** (from 4.13.13) everywhere it is declared, for GHSA-h7mg-cq63-vhpq (RegExpRouter skips wildcard middleware), GHSA-4m76-xfj5-7975 (`mount()`), GHSA-4h7h-rv7c-7m2v (`validator('form')`), GHSA-46wx-v44x-9hh2 (`csrf()`) and GHSA-3gg2-335m-rxc6 (`css`); **@hono/node-server 2.1.11** (GHSA-jpvv-r467-5p4w, GHSA-qv5m-9pm6-hqp3, GHSA-rmxm-3fg6-px4f).
- **react-router 8.5.3**, **ws 8.23.1** and **minimatch 11.0.12** (a major; the plugin packlist's `Minimatch` use is unchanged) in the packages that declare them.
- **KaTeX 0.19.1** (from 0.16.47) for GHSA-238p-pmpm-9mq7. KaTeX 0.18 prefixed several of its CSS classes with `katex-`; prose.css targets none of the renamed ones.
- Transitive copies moved within their parents' ranges: dompurify 3.5.1, undici 8.14.1, cross-spawn 7.1.2, protobufjs 7.6.6, follow-redirects 1.16.3, and @aws-sdk/xml-builder, which no longer depends on fast-xml-parser.
- `pnpm-workspace.yaml` overrides, each with its advisories and removal condition: `katex` (rehype-katex still asks for 0.16), `minimatch@9` / `minimatch@10` and `tar@7` (electron-builder's build-time copies), `@electron/rebuild>node-gyp` 13 (node-gyp 12 cannot use tar 8; our packaging never runs it), and the existing `@hono/node-server` floor raised to 2.1.6. The `undici@6` override is gone: node-gyp 13 no longer pulls undici 6.

Not fixed: glob 7.2.3 (GHSA-c6wh-w8c3-cv3g). Only @electron/asar 3.4.1 uses it, which every app-builder-lib release up to 26.18.0 pins exactly, and which calls glob through `promisify`, so glob 14 cannot replace it. The desktop build sets `asar: false`, so it never runs.
