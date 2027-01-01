export const workbenchStrings = {
  workbenches: {
    frameUnavailable: "The isolated page could not open or stopped responding.",
    configureOnMachine: "Configure models on the machine running this workbench.",
    openBeforeConfiguring: "Open the workbench before configuring models.",
    title: "Workbenches",
    count: (n: number) => `${n} ${n === 1 ? "workbench" : "workbenches"}`,
    open: "Open workbench",
    /** The Agent-wide switch on the Plugins tab's Workbenches sub-page, and what it does. */
    enableAll: "Enable workbenches",
    enableAllHint:
      "With it off, none of this agent's workbenches run: they leave the chat page and the App Center, and their pages stop opening. Each workbench keeps its own switch, its data and its versions, and turning this back on restores them as they were.",
    /** One workbench's own switch (its accessible name). */
    enableOne: (name: string) => `Enable ${name}`,
    /** The word beside a workbench's own switch, which flips it too. */
    enableLabel: "Enable",
    /** Why a workbench's switch is greyed: the Agent-wide one is off. */
    offByAll: "Enable workbenches is off. Turn it on first.",
    /** The full-page route of a switched-off workbench. */
    offPage:
      "This workbench is turned off. You can turn it on under Plugins › Workbenches in the agent's settings.",
    noMatches: "No matching agents.",
    searchAgents: "Search agents",

    reload: "Reload",
    /**
     * "Fix with AI"'s prompt for a workbench whose files do not load, written into the new chat's
     * composer; the user reads and sends it. `machine` is null on this server, else the machine
     * with its alias (null when the page does not know it).
     */
    repairPrompt: (w: {
      id: string;
      name: string;
      agentId: string;
      machine: { label: string | null } | null;
      error: string;
    }): string =>
      [
        `The workbench \`${w.id}\`${w.name === w.id ? "" : ` ("${w.name}")`} of the Agent \`${w.agentId}\` does not load${
          w.machine === null
            ? ""
            : w.machine.label === null
              ? " (it is on a connected machine, and this conversation runs on that machine too)"
              : ` (it is on the connected machine "${w.machine.label}", and this conversation runs on that machine too)`
        }. Its folder is \`<app_data_dir>/agents/${w.agentId}/agent_state/workbenches/${w.id}/\`.`,
        `The load error, verbatim:\n${w.error}`,
        "A load is the server type-checking the workbench's `index.ts` and every file it imports (the TSX pages under `ui/` included) strictly, under options the host fixes: `strict`, NodeNext, and no `@types` but the `@types/node` the server carries; a `tsconfig.json` in the folder is not read. Any diagnostic fails the load, and the version that last loaded keeps serving. Saving any file in the folder loads it again, and `.build/status.json` in the folder records how the last load went (`ok`, `error`, `hints`): read it after every edit. The `penguin-plugin` Skill describes the folder's layout and the host's interface.",
        "Find out why it does not load. If the error comes from what the platform provides rather than from the workbench's own code — Node's or TypeScript's declarations missing (such as TS2688, no type definition file for `node`), the host's types (`.harness/plugin.d.ts`), how PenguinHarness was packaged — say so plainly, change nothing, and suggest I report it as a PenguinHarness problem.",
        "Otherwise fix the workbench's code. Tell me what you intend to change before you change its files.",
      ].join("\n\n"),
    /** "Fix with AI" could not read the Agents it picks the default one from: the failure's words follow. */
    repairAgentsFailed: (reason: string) =>
      `Couldn’t read the Agents to hand the repair to: ${reason}`,
    history: "History",
    /** The full-page route while it is still finding out which page it should show. */
    loadingPage: "Opening the page…",
    noHistory: "No versions recorded yet.",
    current: "current",
    restore: "Restore",
    restoreTitle: "Restore version",
    /** History holds the versions that loaded, so only edits that never loaded are lost; the state file is data and stays. */
    restoreConfirm: (revision: string) =>
      `Restore version ${revision}? The workbench's files are replaced by that version and reloaded at once; its data (state.json) stays. Edits that never loaded successfully are lost.`,
    remove: "Remove",
    exitToWindow: "Exit full screen (back to the app window)",
    exitFullPageButton: "Exit full screen",
    exitBallTuck: "Tuck to the edge",
    exitBallShow: "Show the exit button",
    retryHistory: "Retry",
    exitHint: (palette: string | null): string =>
      palette === null
        ? "Open the command palette to leave full screen."
        : `Press ${palette} for the command palette to leave full screen.`,
    noSuchPage: "This workbench does not exist or has no page.",
    removeConfirm:
      "Delete this workbench and its data? Its past versions will no longer be listed.",
    removeYes: "Remove",
    removeNo: "Keep",
    importTitle: "Import workbench",
    importChatTitle: "Recommended: import it by chatting with the agent",
    importChatWhy:
      "The agent reads the source, reviews its pages and server code, then installs the workbench on this agent and reloads it.",
    importSourceLabel: "Workbench source",
    importSourceHint:
      "A web page / GitHub repo or directory / local path / an install command from another ecosystem / a description",
    importSourcePlaceholder: "https://…, a git repo, /path/to/workbench, or a description",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<source>",
    importPromptLabel: "Prompt to send to the agent (preview)",
    /** Per-source lead sentence of the generated import prompt; composed with importPromptTail by buildWorkbenchImportPrompt (the agents feature's workbench-import.ts). */
    importPromptLead: {
      webUrl: (s: string): string =>
        `Please read this page and import the workbench it describes: ${s}.`,
      repoUrl: (s: string): string =>
        `Please fetch this repository or directory (git clone or fetch it directly), locate the workbench directory holding its package.json, and import it: ${s}.`,
      localPath: (s: string): string =>
        `Please read the workbench files under this local path directly and import them: ${s}.`,
      command: (s: string): string =>
        `This is an install command from another ecosystem — do not run it blindly: work out what it would install, fetch the same content from its repository or registry, then import it as a workbench: ${s}.`,
      reference: (s: string): string =>
        `Please resolve this reference or description to its source (repository, marketplace, or docs page) and import it as a workbench: ${s}.`,
    },
    /** The fixed tail joined after the lead (the agents feature's workbench-import.ts): the review step, the package layout and the install target, named by Project and Agent id. */
    importPromptTail: (projectId: string, agentId: string): string =>
      [
        "Read every file of the source in full before installing anything. A workbench's pages run inside the app and its server handlers run on this server, so review it for anything that sends data out, runs commands it does not need, or reaches outside its own directory; if anything looks wrong, stop and tell me instead of installing it.",
        `Once it is safe, lay it out the way the penguin-plugin skill describes (package.json with penguin.modules, index.ts and ui/), put it in agent_state/workbenches/<id>/ of agent "${agentId}" in Project "${projectId}" (the directory name is the workbench id), reload it and check that it loads, then tell me what it does and which pages it adds.`,
      ].join("\n"),
    importCopyPrompt: "Copy prompt",
    importOpenChat: "Open a new chat",
    importUploadTitle: "Upload a workbench zip",
    importUploadDesc:
      "package.json at the zip root, or exactly one top-level directory containing it (the directory name is the workbench id); no state.json, hidden files or node_modules.",
    importUploadAction: "Choose zip file",
    importUploading: "Uploading…",
    importDoneToast: "Workbench imported",
    importOverwriteTitle: "Overwrite existing workbench",
    importOverwriteBody: (name: string): string =>
      `The workbench "${name}" already exists. Overwriting replaces its source; its data (state.json) stays. Versions that loaded can still be restored from History; local edits that never loaded are lost. Continue?`,
    /** An import whose files were written but did not load: the load's own error follows. */
    importLoadFailedToast: (error: string): string =>
      `The workbench was imported, but it failed to load: ${error}`,
    importOverwriteAction: "Overwrite",
    /** The row's More menu: downloads the workbench's source as a zip. */
    exportWorkbench: "Download ZIP",
    /** The row's text button: opens the workbench beside a new chat. */
    openAction: "Open",
    /** The row's "⋯" button, which holds its other actions. */
    more: "More",
    /** The More menu's row that lists the recorded versions. */
    historyAction: "Version history",
    /** Removal in a running app's row menu, where a bare "remove" would read as closing the app. */
    removeWorkbench: "Remove workbench",
    /** A full page's command in the palette: the app, then what it does. */
    paletteAction: (app: string, action: string): string => `${app}: ${action}`,
    /** The full page's way out when it was opened from the App Center. */
    exitToAppCenter: "Exit full page (back to the App Center)",
  },
  appCenter: {
    title: "App Center",
    loading: "Loading…",
    emptyTitle: "The App Center is empty",
    empty:
      "A workbench is a page an agent hosts beside the chat. The ones your agents create appear here.",
    /** A tile whose current files failed to load: it still opens, and its menu shows the error. */
    broken: "Failed to load",
    /** A live tile whose latest reload failed: the prior instance keeps serving. */
    brokenServing: "Reload failed (previous version running)",
    /** A tile whose app is still being built: it opens once the build is done. */
    building: "Building",
    /** A tile whose app is running behind the grid, its window minimized. */
    running: "Running",
    /** The hint of a building or failed tile: why it does not open, or where its error is. */
    buildingTip: (title: string, agent: string) =>
      `${title}, from ${agent}. Building; it opens once the build is done`,
    failedTip: (title: string, agent: string) =>
      `${title}, from ${agent}. Failed to load; its menu shows the error`,
    failedServingTip: (title: string, agent: string) =>
      `${title}, from ${agent}. Reload failed; previous version still running. Its menu shows the error`,
    /** A tile's accessible name: the title it shows, then its Agent and, when it has one, its state. */
    tileName: (title: string, agent: string, state: string | null) =>
      state === null ? `${title}, ${agent}` : `${title}, ${agent}, ${state}`,
    systemTileName: (title: string, state: string | null = null) =>
      state === null ? `${title}, system app` : `${title}, system app, ${state}`,
    workbenchesEmptyTitle: "No apps from agents yet",
    /** A folder's accessible name: its apps, and how many of them are running. */
    folderName: (name: string, count: number, running: number) =>
      `${name}, folder, ${count} ${count === 1 ? "app" : "apps"}${running > 0 ? `, ${running} running` : ""}`,
    /** The name a new folder is given: two tiles dropped together, or the dialog's starting name. */
    newFolder: "New folder",
    /** The page header's button that opens the new-folder dialog. */
    hiddenWorkbenches: "Hidden workbenches",
    noHiddenWorkbenches: "No hidden workbenches.",
    restoreWorkbench: "Show in App Center",
    newFolderAction: "New folder",
    menu: {
      open: "Open",
      openFullScreen: "Open full screen",
      moveTo: "Move to…",
      moveForward: "Move forward",
      moveBackward: "Move backward",
      removeFromFolder: "Remove from folder",
      removeFromAppCenter: "Remove from the App Center",
      viewInSettings: "View in agent settings",
      showError: "Show error",
      rename: "Rename",
      dissolve: "Ungroup",
      restoreDefault: "Restore default order",
      /** Opens the new-folder dialog: the empty space's first row, and the first row of "Move to…". */
      newFolder: "New folder…",
      /** The first row of the "Move to…" page, back to the menu. */
      back: "Back",
      /** "Move to…": the folders it can join, then the apps it can make a new folder with. */
      toFolders: "Into a folder",
    },
    restoreTitle: "Restore default order",
    restoreBody:
      "The App Center goes back to its default order: your order and folders are cleared. The apps themselves are not changed.",
    restoreConfirm: "Restore default",
    renameTitle: "Rename folder",
    folderNameLabel: "Folder name",
    folderNameHint: "Up to 40 characters",
    /** The new-folder dialog: a name, and the apps to put in it. */
    newFolderTitle: "New folder",
    newFolderApps: "Apps to put in it",
    /** An app already in a folder: picking it takes it out of that one. */
    newFolderInFolder: (name: string) => `In “${name}”; picking it moves it to the new folder`,
    newFolderCreate: "Create",
    errorTitle: (title: string) => `${title} failed to load`,
    /** A failed tile with no recorded message (an older status file). */
    errorUnknown: "No error message was recorded. Open the app to see how it loads.",
    /** The windowed app's title bar. */
    windowClose: "Close",
    windowFullScreen: "Open full screen",
    exitToWindow: "Exit full page (back to the app window)",
    /** The "Remote machine apps" folder: the other machines' apps, read only once it is opened. */
    remoteFolder: "Remote machine apps",
    remoteFolderName: (machines: number) =>
      `Remote machine apps, ${machines} ${machines === 1 ? "machine" : "machines"}, read when opened`,
    /** A machine's section in the remote folder when it shows no apps, and why. */
    remoteOffline: "Not connected",
    remoteFailed: "Could not be read",
    remoteEmpty: "No apps",
    /** The search box over the grid: it filters by name, across folders. */
    searchLabel: "Search apps",
    searchPlaceholder: "Search apps",
    searchResults: "Search results",
    searchEmpty: "No matching apps",
    /** The row of the apps opened last, over the grid. */
    recent: "Recently used",
    /** The grid's own section, under the recent row. */
    allApps: "All apps",
    /** Machines whose apps could not be read just now: what they last showed stays on the grid. */
    machinesOffline: (names: string) =>
      `Currently unreachable: ${names}. Cached items are still visible.`,
    legacyBenchmark: {
      notice:
        "The Evaluation Center is now the Self-Evolution Workbench, an app of the default Agent. No Agent in this Project has it yet.",
      install: "Install on the default Agent",
    },
    aiCreateTitle: "Create an app with AI",
    aiCreateDescription: "The agent you pick builds a workbench and puts it in the App Center.",
    aiCreatePlaceholder: "Describe the app you want, such as a board for daily to-dos",
    /** The fixed instruction after the user's draft: an app of the Agent's own, a plugin package with a workbench, shown here. */
    aiCreateTail:
      "Build it as an app of your own, not as a separate project: settle the interface with the web-design Skill, then follow the penguin-plugin Skill to make it a plugin package with a workbench, install it on this agent, and check that it loads and has its tile in the App Center. Tell me its name when you are done.",
    aiCreateExamples: {
      board: {
        label: "Daily to-do board",
        description: "Cards in columns by status, to add, drag and delete",
        prompt:
          "Make a daily to-do board: cards in three columns, To do, Doing and Done, which I can add, drag and delete, with the data kept in the workbench.",
      },
      digest: {
        label: "Page digest",
        description: "Paste a link and the agent reads it for you",
        prompt:
          "Make a page digest tool: I paste a link, the agent reads the page and gives a three-line summary and the key points, and past digests are listed newest first.",
      },
      expenses: {
        label: "Expense log",
        description: "A form, monthly totals and an export",
        prompt:
          "Make an expense log: enter the date, amount, category and a note, see totals by month, and export them as CSV.",
      },
    },
  },
};
