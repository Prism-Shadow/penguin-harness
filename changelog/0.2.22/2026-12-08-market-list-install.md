# The plugin market is a simple list with an install guide

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `web`, `ui`, `server`, `library/plugin`, `library/auth`
- **PR:** [#2075](https://github.com/Prism-Shadow/penguin-harness/pull/2075)

[中文版](2026-12-08-market-list-install.zh.md)

The in-app plugin market opens as a list, like an app store. Each row shows the plugin's icon, its name, one line of description, a quiet meta line (version, how many Agents use it, an update waiting, the machine it comes from) and exactly one action. The action reads Install for a plugin no Agent has, Open once an Agent has it, and Installed for a running server module that adds nothing to an Agent. Clicking the rest of the row opens the detail. A plugin this build cannot fully run says so in its meta line, with the reason on hover.

Under the header, one quiet line replaces the two full-width notices: it counts the plugins with an update waiting and those this build cannot fully run (「1 can be updated · 1 cannot run fully on this version」), with Update and Dismiss as text actions.

The header keeps the search box, a list / cards switch beside it (two icon buttons), an admin's 「Import plugin」 button, and one overflow menu. The menu holds which machines to show, incompatible plugins, and an admin's batch download and plugin sources; it is not shown when it would be empty. The category tabs are the only filter; the grouping and sort selects are gone, and the list follows the curation's order. The list is the default for every account that has not chosen a view; the chosen view is remembered per account, so another browser signed in to the same account opens on it too. In card view each card shows the plugin's calm cover and the same single action as its row.

Install opens a guide in four steps:

1. About: the icon, publisher, version, description and what the plugin adds.
2. Location: the Agents to install it on. It starts on the Agents the last install went to, else the current Agent. Several can be chosen, Agents of one name show their ids, and a new blank Agent can be created there. When the server's part still has to run, Install may run it alone, with no Agent chosen.
3. Install: the server install first when needed, with its staged progress, then each Agent in turn.
4. Done: Open goes straight to the plugin.

Open uses the Agent that most recently installed the plugin in this browser, else the current Agent. A plugin with a workbench opens that workbench; one without starts a new chat with that Agent. The browser keeps a small per-Project record of installs for this, under a new local storage key.

The detail gains an 「Installed on」 section listing the Agents that carry the plugin, each with Update, Set up and Uninstall (confirmed). An admin's Uninstall from server, for a package an admin installed, sits with the detail's other server actions. The old install sheet's Agent list with its radio buttons is gone. The UI package adds `StoreList`, `StoreRow` and `StepTrail`, with specimens on the gallery's showcase board, and `useShowcaseLayout` takes a default layout.
