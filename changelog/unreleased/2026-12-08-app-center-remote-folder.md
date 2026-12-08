# The App Center shows this machine's apps, with search and a recently used row

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `web`, `library/workbench`
- **PR:** [#2074](https://github.com/Prism-Shadow/penguin-harness/pull/2074)

[中文版](2026-12-08-app-center-remote-folder.zh.md)

The App Center now lists only this server's apps and sends no request to other machines when it opens. When the Project has other machines, the grid ends with a "Remote machine apps" folder. Opening it reads each machine and lists its apps under the machine's alias. While a machine is first read, its section shows placeholder tiles. A machine that is not connected, has no apps or could not be read shows one quiet line instead, with Retry when the read failed. Closing and reopening the folder in the same visit does not read the machines again. A link or reload that names a machine's app still opens it. The folder cannot be moved or renamed, and its apps have no move actions. A machine's app placed on the grid earlier keeps its key in the stored arrangement. The grid no longer shows it there.

A search box above the grid filters apps by name, in Chinese or English, including apps inside folders. A machine's apps match only after the remote folder has read them, so typing never reads a machine. Enter opens the first match and Esc clears the box. The box takes focus when the App Center opens on its own grid with a mouse or trackpad.

A "Recently used" row above the grid shows the last eight apps opened, newest first, each once. It is hidden while searching and while empty. This browser keeps the list per account and Project.
