# Let administrators open Projects without joining them

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `library/project`
- **PR:** [#2585](https://github.com/Prism-Shadow/penguin-harness/pull/2585)

[中文版](2026-12-29-admin-project-access.zh.md)

Administrators and Agents using the local API token gained access to all Projects without a membership grant. Renaming and deleting a Project remained owner-only operations.
