# The App Center shows this machine's apps, with search and a recently used row

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `web`, `ui`, `library/workbench`, `library/agent`
- **PR:** [#2074](https://github.com/Prism-Shadow/penguin-harness/pull/2074)

[中文版](2026-12-08-app-center-remote-folder.zh.md)

The App Center now lists only this server's apps and sends no request to other machines when it opens. When the Project has other machines, the grid ends with a "Remote machine apps" folder. Opening it reads each machine and lists its apps under the machine's alias. While a machine is first read, its section shows placeholder tiles. A machine that is not connected, has no apps or could not be read shows one quiet line instead, with Retry when the read failed. Closing and reopening the folder in the same visit does not read the machines again. A link or reload that names a machine's app still opens it. The folder cannot be moved or renamed, and its apps have no move actions. A machine's app placed on the grid earlier keeps its key in the stored arrangement. The grid no longer shows it there.

A search box in the title row, the same page-header search the Agents page uses (same size, first among the title row's actions), filters apps by name, in Chinese or English, including apps inside folders. A machine's apps match only after the remote folder has read them, so typing never reads a machine. While searching, the matches show under a "Search results" section header with their count. Enter opens the first match and Esc clears the box. The page opens with the box unfocused; typing a character while the App Center has the focus and no text field is focused moves the caret into the box and starts the search.

The page has two sections, each under a ruled section header: "Recently used" and "All apps". "Recently used" is one row of up to eight apps opened last, newest first, each once, on the grid's columns; apps that do not fit are left out rather than wrapped. It is hidden while searching and while empty. This browser keeps the list per account and Project. "All apps" is the grid; when there is no recent row, the grid stands alone without a header.

The Agents page's search box is now the same shared component: it looks the same, and gains a clear button and Esc to clear. The App Center now sits in the same page frame as the Agents page, so the title and the content's left and right edges line up when switching between the two.
