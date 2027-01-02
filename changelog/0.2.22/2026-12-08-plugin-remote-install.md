# Plugin imports land on the machine in view, and a .tgz installs

- **Date:** 2026-12-08
- **Type:** fix
- **Scope:** `web`, `server`, `cli`, `ui`
- **PR:** [#2079](https://github.com/Prism-Shadow/penguin-harness/pull/2079)

[中文版](2026-12-08-plugin-remote-install.zh.md)

**Import plugin** installs into the library of the machine the Plugins page shows. With a machine picked in the header, the link, the npm name and the uploaded file are sent through that machine's connection, so the machine fetches, unpacks and keeps the package. The **Agent** tab opens the chat with that machine's default agent, the dialog's heading and the toast name the machine, and **Fix with AI** on a machine's plugin opens on that machine too. Before, every import went into this server's library, whatever the header said.

The import dialog's file tab (formerly **Zip**) and `penguin plugin install <file.tgz>` take a package tarball as `npm pack` writes it, such as a release's `.tgz`. The server reads an uploaded tarball through npm's own parser, inflating it a slice at a time within the upload caps, and the CLI unpacks one into a scratch folder first. Either refuses a path that would land outside the package.

A link the server cannot fetch is reported as its host being unreachable (`github.com could not be reached for the link …`), not as the npm registry not answering.

`penguin agent plugin add <plugin...> --agent-id <id>` and `penguin agent plugin rm <plugin> --agent-id <id>` install and uninstall library plugins on an agent. The Agent plugin routes take a plugin by its name or by the npm package name `penguin plugin list` prints. After `penguin plugin install`, the next step it prints names `penguin agent plugin add`.

A plugin whose copy on an agent is newer than the library's, for instance after an older version went into the library, reads **Newer than library** on the agent's Plugins tab, its hint saying which version the library has, and offers **Use library version**, whose confirmation names that version and says the agent's newer copy is replaced. A library install still never changes an agent's copy. **Update available** names the library's version too.

A menu row's cut-off label shows its whole text beside the menu instead of over the row below. Beside a row at the window's right edge, the tooltip turns left. The plugin pickers in the new-agent and employee dialogs say "No matching plugins" for a search that finds nothing.

In the Chinese interface, a plugin, Agent or machine name in the Plugins page, the plugin market and an agent's Plugins tab is set off by a space only where it meets Chinese with a Latin letter or a digit: a Chinese name runs into the sentence around it (「卸载默认自进化工具包」, but 「卸载 LlamaFactory」).
