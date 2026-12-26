# Links to the App's own pages in a reply open in place

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2086](https://github.com/Prism-Shadow/penguin-harness/pull/2086)

[中文版](2026-12-08-reply-app-links.zh.md)

A link in a conversation to any page of the App now opens that page in place, through the App's own navigation, with its query and hash kept. Before, only links to a conversation (`/chat/<id>`) and to company mode (`/org…`) did; every other in-App address, such as the workbench task link the LLaMA-Factory Skill writes after it starts a training run (`/app/<project>/<agent>/llamaboard/main?at=…`), was taken for a file path outside the Workspace and did nothing when clicked.

## Details

- Whether a link names a page of the App is read from the live page table the router mounts, pages contributed by plugins and the server included, so a new page needs no change here. An address only the home catch-all answers is not a page.
- A rooted path inside the Session's Workspace still opens in the Files panel, even where a page shares its shape. An absolute path outside the Workspace that names no page still does nothing, and external links still open in a new tab.
