# Sign in before the full Harness is installed

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `server`, `library/auth`, `library/project`, `library/plugin`
- **PR:** [#2496](https://github.com/Prism-Shadow/penguin-harness/pull/2496)

[中文版](2026-12-29-minimal-core-boot.zh.md)

A new Home can now start with the Db library alone. After the remaining libraries arrive, the server opens the default Project without asking the user to sign in again. If setup stops midway, the next full startup resumes the unfinished Project without replacing existing models or edited App files.
