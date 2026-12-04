/**
 * English dictionary (constrained by the `Strings` type to the same shape as zh):
 * locale switching goes through state/locale.tsx.
 * Keep domain terms capitalized — Workspace, Token, Task, Session, Project, Trace.
 * "agent" is a common noun: lowercase mid-sentence, capitalized only at the start
 * of a label/sentence or in a proper name (Agent State).
 */
import type { AccentChoice } from "@prismshadow/penguin-ui/boot";
import type { ThinkingLevelName } from "@prismshadow/penguin-core/interfaces";
import type { PeakWindows } from "./peak-windows";
import { terminalEn } from "../features/terminal/strings";
import type { ProtocolClientType } from "./protocol-client-types";
import { EVOLUTION_DEMO } from "./evolution-demo";
import type { Strings } from "./strings";

export const en: Strings = {
  appName: "PenguinHarness",

  nav: {
    chat: "Chat",
    newChat: "New chat",
    agents: "Agents",
    plugins: "Plugins",
    usage: "Cost Center",
    traces: "Trajectories",
    /** The work-mode switch above the switcher row, and its default option (the other options are the contributed modes' own). */
    workMode: "Work mode",
    modeDev: "Development",
    // Collapsed-rail tooltips (product-specified wording; new chat reuses chat.newSessionMenu, the pages use their own titles, PageData.title).
    lastConversation: "Last conversation",
    // The rail avatar's tooltip says what the control does; who is signed in stays in its accessible name.
    userSettings: "User settings",
    collapseSidebar: "Collapse sidebar",
    expandSidebar: "Expand sidebar",
    resizeSidebar: "Resize sidebar",
    back: "Back",
    forward: "Forward",
    collapseGroup: "Collapse",
    expandGroup: "Expand",
    pinGroup: "Pin group",
    unpinGroup: "Unpin group",
    /** A nav entry's favourite toggle (a star): a favourite stays visible when the collapsible area folds. */
    pinEntry: "Add to favorites",
    unpinEntry: "Remove from favorites",
    /** Company mode's page entries (S.nav.org.<key>, the COMPANY_NAV_KEYS manifest). */
    org: {
      overview: "Overview",
      chart: "Org Chart",
      calendar: "Calendar",
      tickets: "Tickets",
      finance: "Finance",
      handbook: "Handbook",
      /** The proposals page a plugin contributes (ORG_PAGE_RENDERERS); the row exists only while the plugin does. */
      proposals: "Proposals",
    },
  },

  window: {
    minimize: "Minimize",
    maximize: "Maximize",
    restore: "Restore",
    close: "Close",
  },

  /** Machines page: the server's own ssh hosts, and installing this build on one. */
  machines: {
    pageTitle: "Machines",
    imageVersion: (version: string) => `This server: ${version}`,
    noImage:
      "This server has no install image to push. A packaged or tarball install carries one, and a source checkout builds one for each install; this server is neither.",
    checkoutImageFailed:
      "This server runs from a source checkout and could not build the install image it puts on machines. The build said:",
    empty: "No machine left to add.",
    search: "Search machines…",
    noMatch: "No machine matches.",
    localTitle: "this server",
    noneInUse: "No machine in use yet.",
    sshHint:
      "Machines come from the loaded machine kinds: an ssh host is one this server's account can ssh into by key (declared in ~/.ssh/config); WSL distros and containers appear once their plugin is enabled on the Plugins page.",
    now: "now",
    allHosts: (count: number) => `${count} more`,
    expand: "Expand",
    fewer: "Collapse",
    definition: {
      newVerb: "New",
      configureVerb: "Configure",
      newTitle: "New machine",
      addTitle: (kind: string) => `New machine: ${kind}`,
      editTitle: (kind: string) => `Configure machine: ${kind}`,
      configure: "Configure this machine's definition",
      kind: "Kind",
      add: "Save",
      forgetVerb: "Remove",
      forgetWhy:
        "Removes only this definition and the machine's record from this server; nothing over there (a container, say) is deleted.",
      added: (name: string) => `Created ${name}. Enable it from Add machines….`,
      saved: (name: string) => `Updated ${name}.`,
      forgotten: (name: string) => `Removed ${name}.`,
      foreign:
        "This definition was not written by PenguinHarness and may carry options this form does not know; edit it where it lives (~/.ssh/config for an ssh host).",
      noKinds: "None of the loaded machine kinds is defined by hand.",
    },
    add: "Add machines…",
    addSelected: (count: number) => `Enable these ${count}`,
    use: "Enable",
    stopUsing: "Disable",
    updateAll: (count: number) => `Update all (${count})`,
    updateAllConfirm: (count: number) =>
      `Update ${count === 1 ? "this machine" : `these ${count} machines`} to this server's version? Each one reinstalls the program, restarts its server and reconnects, so anyone using it is briefly cut off.`,
    /** Asked before letting a machine go: the connection drops, the install stays. */
    stopUsingOne: (alias: string) =>
      `Disable ${alias}? This Project disconnects from it and stops listing it; whatever is running through it is cut off. The program stays on that machine, so you can enable it again later.`,
    state: {
      serving: "Running",
      queued: "Queued",
      working: "Working",
      ready: "Running",
      reconnecting: "Reconnecting",
      reconnectStopped: "Reconnect stopped",
      reconnectFailed: "Reconnect failed",
      failed: "Failed",
      installedOnly: "Installed",
      behind: "Update available",
      restartNeeded: "Restart needed",
      notConnected: "Not connected",
      unreachable: "Unreachable",
      stopped: "Stopped",
      linkedStopped: "Connected, not running",
      notInstalled: "Not installed",
      unknown: "Not checked",
      signInRefused: "Sign-in refused",
    },
    phase: {
      build: "Building the install image…",
      check: "Checking the machine…",
      install: "Installing the program…",
      handover: "Sending the build…",
      restart: "Restarting its server…",
      connect: "Connecting…",
      sync: "Syncing the config…",
      stop: "Stopping its server…",
      remove: "Removing the program…",
    },
    step: {
      build: "Build the install image",
      check: "Check the machine",
      install: "Install the program",
      handover: "Send the build",
      restart: "Restart its server",
      connect: "Connect",
      sync: "Sync the config",
      stop: "Stop its server",
      remove: "Remove the program",
    },
    stepOf: (step: number, total: number) => `step ${step} of ${total}`,
    queued: "Waiting its turn behind the machines before it.",
    working: "Working…",
    failedAt: (step: string) => `Failed at "${step}".`,
    replaceProgram: "Force install",
    replaceProgramWhy: "Reinstalls the program even if the version already matches",
    replaceProgramConfirm: (alias: string) =>
      `Force install on ${alias}? Whatever is on that machine now, this server's build is installed and its server restarted; anyone using it will be interrupted.`,
    refusedSelf: (alias: string) => `${alias} is the machine this server runs on; nothing to add.`,
    refusedUnknown: (alias: string) => `${alias} is no longer listed on this server.`,
    composer: {
      reconnecting: "That machine is reconnecting…",
      reconnectStopped: "That machine stopped reconnecting — retry it from the Machines page",
      stopped: "That machine's server is stopped — start it from the Machines page",
      notConnected: "That machine is not connected — enable it from the Machines page",
      missing: "That machine is not on this Project's machine list",
      signInRefused:
        "That machine refused this server's sign-in — change its SSH settings on the Machines page",
      failed: (message: string) => `That machine did not answer: ${message}`,
    },
    refusedKind: (alias: string) =>
      `${alias}'s machine kind is not loaded: enable it on the Plugins page first.`,
    kindUnavailable: "kind unavailable",
    details: "Details",
    detailInstalled: "Installed",
    detailSince: "Since",
    detailVersion: "Version",
    detailStarted: "Started",
    detailServer: "Server",
    detailChecked: "Checked",
    detailMachineId: "Machine id",
    detailRoot: "Server root",
    /** The API socket this server holds to the machine (machines-view's socketReading). */
    detailSocket: "API socket",
    socket: {
      connected: "Connected",
      dialling: "Dialling",
      refused: "Refused",
      unanswered: "Can't connect",
      failed: "Failed",
    },
    restartNeededReason:
      "This machine is on a different version, so its conversations won't update by themselves. Click Restart server; if that doesn't help, click Reinstall.",
    agentsUnreachable: "That machine is not connected — use it from the Machines page",
    adminOnly: "Only an admin can manage machines.",
    updateNotice: (count: number) =>
      count === 1 ? "1 machine to update" : `${count} machines to update`,
    card: {
      local: "local",
      ssh: "ssh",
      updateNeeded: "Update needed",
      update: "Update",
      use: "Use",
      settings: "Settings",
      syncConfig: "Sync config",
      delete: "Delete",
      localUndeletable: "This server cannot be deleted",
      why: {
        reconnecting: "Reconnecting…",
        reconnectingFor: (span: string) => `Reconnecting… for ${span}`,
        stopped: "Server stopped",
        notConnected: "Not connected",
        notInstalled: "Not installed yet",
        failed: "The last job failed",
        windows: "Windows machines cannot be connected yet",
      },
    },
    detail: {
      describeRemote: (alias: string) =>
        `A remote machine, reached by its machine kind as ${alias}.`,
      describeLocal: "The machine this server runs on; no ssh involved.",
      newerAvailable: (version: string) => `${version} is available`,
      facts: "Details",
      progress: "Progress",
      actions: "Actions",
      fact: {
        connection: "Connection",
        viaSsh: (alias: string) => `ssh · ${alias}`,
        local: "This machine, no ssh",
        host: "Address",
        root: "Data directory",
        service: "Remote server",
        serviceLocal: "Server",
        running: (port: number) => `Running on port ${port}`,
        stopped: "Stopped",
        unreachable: "Unreachable",
        checked: "Last checked",
        installed: "Installed",
        version: "Version",
        latest: (version: string) => `${version} (latest)`,
        behind: (version: string, latest: string) => `${version} · ${latest} available`,
        installedAt: "Installed on",
        started: "Started",
        machineId: "Machine id",
      },
      copyMachineId: "Copy machine id",
      lastJobDone: "The last job finished.",
      failedAtStep: (step: string, message: string) => `Failed at "${step}": ${message}`,
      showLog: "Show log",
      logLabel: "Job log",
      /** The one thing to do for a machine, and what it does, said beside it. */
      primary: {
        update: "Update",
        updateWhy: (version: string) =>
          `Updates to ${version}, restarting its server and reconnecting.`,
        start: "Start server",
        startWhy: "Starts the server on that machine and connects.",
        connect: "Connect",
        connectWhy: "Connects to the server on that machine, starting it first if needed.",
        tryAgain: "Try again",
        tryAgainWhy: "Tries ssh again; make sure the machine is on and reachable first.",
        retry: "Retry",
        retryWhy: "Runs the whole job again from the start",
      },
      copyLog: "Copy log",
      retry: "Retry",
      reinstallHint: "If Retry doesn't help, click Reinstall above.",
      checking: "Checking this machine…",
      toolbar: {
        label: "Machine actions",
        enable: "Enable",
        update: "Update",
        stop: "Stop server",
        start: "Start server",
        restart: "Restart server",
        syncConfig: "Sync config",
        configure: "Configure SSH",
        reinstall: "Reinstall",
        uninstall: "Uninstall",
      },
      configSync: {
        synced: (ago: string) => `Config synced · ${ago}`,
        failed: (detail: string) => `Config sync failed: ${detail}`,
        envOnly:
          "Model keys from environment variables can't be synced to this machine. Set the keys by hand first.",
        skippedTitle: "These models were not synced to this machine:",
        skippedModel: (model: string, reason: string) => `${model}: ${reason}`,
        notInMachineBuild:
          "This machine's version doesn't include this built-in model yet; update the machine, then sync config again.",
      },
      maintenance: "Maintenance",
      leave: "Stop using",
      configureSsh: "Configure machine",
      configureSshWhy: "Changes the connection definition for this machine kind",
      hold: {
        moving: "The machine is busy with a job; available when it finishes",
        noImage: "This server has no version to install",
        noConnection: "Not connected, so there is nothing to disconnect",
        unreachable: "The machine could not be reached at the last check",
      },
      reconnect: {
        title: "Reconnecting",
        trying: "Reconnecting…",
        lasting: (span: string) => `for ${span}`,
        attempt: (n: number) => `attempt ${n}`,
        next: (span: string) => `next try in ${span}`,
        now: "trying now",
        lastError: "Last failure:",
        checked: "What the automatic check found:",
        stopped: "Stopped retrying",
      },
    },
    /**
     * The retry row while the server brings a machine back (the card's middle, the dialog's
     * Reconnecting section, a conversation on that machine): `n` is the attempt, `m` the
     * failures in a row that stop the streak.
     */
    retry: {
      /** An attempt running — and a wait whose moment has come. */
      trying: (n: number, m: number) => `Reconnecting (attempt ${n}/${m})`,
      /** Waiting for the next attempt, the seconds ticking. */
      waiting: (seconds: number, n: number, m: number) =>
        `Reconnecting in ${seconds} s (attempt ${n}/${m})`,
      /** The status pill's reason while it waits after a failure. */
      failed: (n: number, m: number) => `Reconnect ${n} of ${m} failed`,
      gaveUp: (m: number) => `Reconnect failed after ${m} attempts`,
      /** A person stopped retrying. */
      cancelled: "Stopped retrying",
      /** ssh refused in a way no retry mends; the reason after it says the fix. */
      stoppedSsh: "Reconnect failed; fix ssh first",
      /** The stored password was refused: no Retry, the fix is in the machine's SSH settings. */
      stoppedPassword: "Sign-in refused; not retrying",
      retryNow: "Retry now",
      stop: "Stop retrying",
      retry: "Retry",
    },
    /** The single steps and the ways out the dialog offers, each with what it does in one line. */
    verbs: {
      install: "Install program",
      installWhy: "Installs this server's version on the machine",
      connect: "Reconnect",
      connectWhy: "Connects to the machine again, starting its server if needed",
      restart: "Restart server",
      restartWhy: "Restarts the server on the machine",
      stopUsingWhy: "Disconnects and removes it from this Project; the program stays installed",
      disconnect: "Disconnect",
      disconnectWhy: "Drops the connection only; the server on the machine keeps running",
      release: "Remove from Project",
      releaseWhy: "This Project stops listing it; the connection and the program stay as they are",
      disconnectConfirm: (alias: string) =>
        `Disconnect from ${alias}? Every Project using it shares this connection, and whatever is running through it is cut off; the server over there keeps running, and you can connect again later.`,
      releaseConfirm: (alias: string) =>
        `Remove ${alias} from this Project? It is no longer listed here and no longer receives this Project's Model config; the program and the connection over there stay as they are, and you can enable it again from Add machines….`,
    },
    check: {
      title: "Connection check",
      skipped: (what: string) => `${what}: not checked.`,
      name: {
        ssh: "ssh sign-in",
        platform: "System",
        tools: "Installer tools",
        download: "Release download",
        disk: "Disk space",
        port: "Port",
      },
      sshPass: (user: string, host: string) =>
        user === "" ? "Signs in over ssh." : `Signs in as ${user} on ${host}.`,
      ssh: {
        "host-key-unknown": (alias: string) =>
          `This server has never connected to ${alias}, and a background connection cannot accept a new host key. Run ssh ${alias} once in a terminal on this server and answer yes.`,
        "host-key-changed": (alias: string) =>
          `${alias}'s host key is not the one on record, so ssh refuses to connect. If the machine was reinstalled, remove the old key with ssh-keygen -R and connect once again.`,
        auth: (alias: string) =>
          `${alias} does not accept this server's key. Add this server's public key to ${alias}'s ~/.ssh/authorized_keys, load the key into ssh-agent, or sign in with a password in the machine's SSH settings.`,
        "password-rejected": (alias: string) =>
          `${alias} rejected the saved password. Enter it again in the machine's SSH settings.`,
        "password-not-offered": (alias: string) =>
          `${alias} does not take a password. Choose key sign-in in the machine's SSH settings.`,
        "key-file": (alias: string) =>
          `The private key file set for ${alias} cannot be used: it is missing, unreadable, or readable by others (it needs 600).`,
        "host-not-found": (alias: string) =>
          `This server cannot find ${alias}'s host name. Check its HostName in the ssh config.`,
        refused: (alias: string) =>
          `${alias} refused the connection: nothing accepts ssh at that address and port.`,
        timeout: (alias: string) =>
          `${alias} does not answer. Check its address and port, and that this server can reach it (a VPN, a firewall, a jump host).`,
        closed: (alias: string) =>
          `The connection to ${alias} was dropped before signing in, by the machine or by something between (a jump host, a firewall).`,
        "ssh-config": (alias: string) =>
          `This server's ssh config has an error, so ssh cannot reach ${alias} with it. Fix the line ssh names.`,
        other: (alias: string) => `Could not sign in to ${alias} over ssh.`,
      },
      platform: (os: string, arch: string) => `System: ${os} ${arch}.`,
      platformWindows: "Windows: it can be installed on, but not connected yet.",
      platformUnsupported: "No release is published for this system or architecture.",
      platformOldGlibc: (glibc: string, need: string) =>
        `This machine has glibc ${glibc}; the Node that PenguinHarness ships needs ${need} or newer. Use a newer Linux system.`,
      platformTerminals: (arch: string, glibc: string, need: string) =>
        `System: Linux ${arch}, glibc ${glibc}. PenguinHarness runs, but terminals need glibc ${need} or newer and will not open on this machine.`,
      platformMusl:
        "This machine uses musl libc (Alpine, for example); the Node that PenguinHarness ships needs glibc. Use a glibc-based Linux system.",
      toolsPass: "It has the tools the installer needs.",
      toolsNoCurl:
        "No curl there: the machine cannot download the release itself, so an install sends it from this server over ssh.",
      toolsMissing: (tools: string) =>
        `Missing tools the installer needs: ${tools}. Install them there, then try again.`,
      downloadFrom: (version: string, source: "both" | "github" | "oss") =>
        `Downloads release ${version} from ${source === "both" ? "GitHub and the mirror" : source === "github" ? "GitHub" : "the mirror"}.`,
      downloadCarried: (version: string) =>
        `The machine reaches neither GitHub nor the mirror, so it cannot download release ${version}; an install sends it from this server over ssh (about 95 MB).`,
      downloadMissing: (version: string) =>
        `Release ${version} has no package for this machine yet, on GitHub or the mirror.`,
      diskPass: (free: string) => `${free} free.`,
      diskTight: (free: string) =>
        `${free} free: enough for one install, with little room to spare.`,
      diskLow: (free: string, need: string) => `Only ${free} free; an install needs about ${need}.`,
      portFree: (port: number) => `Port ${port} is free.`,
      portOurs: (port: number) => `Its PenguinHarness server runs on port ${port}.`,
      portTaken: (port: number) =>
        `Port ${port} is taken by another program. This server starts PenguinHarness on that port, so free it first.`,
      sshSaid: (words: string) => `ssh: ${words}`,
    },
  },

  /** Keyboard shortcuts: the registry's command and group labels (lib/shortcuts/registry.ts). */
  shortcuts: {
    commands: {
      "palette.toggle": "Command palette",
      "sessions.search": "Search sessions",
      "chat.new": "New chat",
      "find.open": "Find in page",
      "find.all": "Find in all areas",
      "sidebar.toggle": "Show or hide the sidebar",
      "dock.toggleRight": "Show or hide the right sidebar",
      "dock.toggleBottom": "Show or hide the bottom panel",
      "terminal.toggle": "Show or hide the terminal",
      "terminal.new": "New terminal",
      "terminal.close": "Close the focused terminal",
      "editor.save": "Save",
      "graph.search": "Search the PR graph",
    },
    groups: {
      general: "General",
      panels: "Panels",
      terminal: "Terminal",
      editor: "Editor",
    },
    /** Where a focus-scoped command wins, for the shadowed-conflict hint. */
    scopes: {
      terminal: "the terminal",
      editor: "the editor",
    },
    unbound: "Not set",
    /** The recorder button's tooltip — it adds a binding to the command rather than replacing one. */
    rebind: "Add shortcut",
    /** The recorder button's idle face: a chord recorded onto the command joins its existing bindings. */
    addBinding: "Add shortcut…",
    /** Each existing binding's remove button. */
    removeBinding: "Remove this shortcut",
    record: "Press the new shortcut…",
    /** Recording's own keys: Esc leaves the command alone; Backspace clears every one of its bindings. */
    recordHint: "Esc cancels · Backspace clears every binding",
    needsModifier:
      "Hold Ctrl or Alt (⌘ or ⌃ on macOS); Shift only together with them. Or use an F key",
    resetRow: "Restore default",
    resetAll: "Reset all",
    resetAllBody: (n: number): string =>
      n === 1 ? "Restore 1 shortcut to its default?" : `Restore ${n} shortcuts to their defaults?`,
    conflictSame: (other: string): string =>
      `Shares its shortcut with "${other}"; only the first in the list fires`,
    conflictShadowed: (other: string, surface: string): string =>
      `In ${surface}, "${other}" takes this shortcut first`,
    browserReserved:
      "The browser keeps this combination for itself; it only works in the desktop app",
    browserCommon:
      "The browser also uses this combination; in a browser tab it takes over that browser function",
    desktopMenuReserved: "Overrides the desktop app's menu shortcut of the same keys",
    saveFailed: "Shortcuts could not be saved to the account",
  },

  /** Port forwarding: the dock's Ports panel, and a machine's Ports page. */
  ports: {
    panelTitle: "Ports",
    here: "here",
    machine: "machine",
    formTitle: "New forward",
    autoPort: "auto",
    localNote:
      "This Workspace is on this server: its ports are reachable on localhost as they are.",
    adminOnly: "Only an admin can forward a machine's port.",
    empty: "No forwarded ports yet.",
    remotePort: "Remote port",
    localPort: "Local port (auto)",
    forward: "Forward",
    copyAddress: "Copy local address",
    open: "Open in browser",
    remove: "Remove forward",
    invalidRemotePort: "The remote port must be a whole number from 1 to 65535.",
    invalidLocalPort: "The local port must be a whole number from 1024 to 65535.",
    statusOnSession: "On the ssh session",
    statusPending: "Waiting for ssh to answer",
    statusNotConnected: "Machine not connected — applied once it is",
    statusFailed: (detail: string) => `Failed: ${detail}`,
    flipDirection: "Flip direction",
    directionIn: "Machine → here: bring a port of the machine's here",
    directionOut: "Here → machine: send a port of ours there",
    samePort: "same",
    machineTitle: (alias: string) => `Port forwards of ${alias}`,
    backToMachines: "Machines",
    machineEmpty:
      "No port forwards on this machine yet. Add one from the Ports panel of a conversation on it.",
    verb: "Ports",
    verbTitle: "Every port forward of this machine",
  },

  /** Server-side terminal (the in-app dock and the standalone /terminal page): the terminal module owns this copy. */
  terminal: terminalEn,

  dock: {
    addTab: "Add panel",
    closeTab: "Close panel",
    hideDock: "Hide sidebar",
    moveToRight: "Move to the right",
    moveToBottom: "Move to the bottom",
    resize: "Resize panel",
    rightDock: "Right sidebar",
    bottomDock: "Bottom panel",
    draftEmpty: "Available once the conversation starts",
    launcher: "Shortcuts",
    launcherCaption: "Shortcuts",
    launcherOpen: "Open",
    launcherClose: "Close",
    launcherPending: "a subagent awaits approval",
    launcherPanels: "Shortcuts",
    launcherHide: "Hide launcher",
    launcherHiddenToast: "Launcher hidden — turn it back on in Settings › Appearance",
    panelUnavailable: "This panel isn't available",
  },

  builtinBrowser: {
    panelTitle: "Browser",
    tabs: "Tabs",
    newTab: "New tab",
    closeTab: "Close tab",
    untitled: "New tab",
    back: "Back",
    forward: "Forward",
    reload: "Reload",
    stop: "Stop loading",
    address: "Address",
    addressPlaceholder: "Search or enter address",
    suggestions: "History",
    more: "More",
    importAction: "Import from browser…",
    clearDataAction: "Clear browsing data…",
    setHomepageAction: "Set homepage…",
    openExternal: "Open in system browser",
    devTools: "Developer tools",
    home: "Home",
    agentBusy: (action: string): string => `An agent is using the browser: ${action}`,
    agentBusyTab: "An agent is using this tab",
    actions: {
      navigate: "opening a page",
      scan: "reading the page",
      exec: "running a script",
      click: "clicking",
      type: "typing",
      screenshot: "taking a screenshot",
      cdp: "sending a DevTools command",
    },
    unavailableTitle: "Built-in browser unavailable",
    unavailableDesktop: "The built-in browser runs in the PenguinHarness desktop app.",
    unavailableShell: "This desktop app is too old for the built-in browser. Update it to use it.",
    unavailableWindow: "No app window is available to show the browser.",
    unavailablePairChrome: "To have agents use your Chrome instead, pair it in Settings › Browser.",
    useChrome: "Use System Chrome",
    startPage: {
      label: "Common sites",
      sites: {
        google: "Google",
        bing: "Bing",
        baidu: "Baidu",
        github: "GitHub",
        stackoverflow: "Stack Overflow",
        wikipedia: "Wikipedia",
      },
    },
    openFailed: (reason: string): string => `Could not open a tab: ${reason}`,
    closeFailed: (reason: string): string => `Could not close the tab: ${reason}`,
    backendGroup: "Browser",
    backendBuiltin: "Built-in",
    backendChrome: "System Chrome",
    chromeConnected: (name: string | null): string =>
      name !== null ? `Chrome: connected · ${name}` : "Chrome: connected",
    chromeNotConnected: "Chrome: not connected",
    chromeNotPaired: "No Chrome paired",
    chromeDisabled: "Chrome connections are off",
    connectChrome: "Connect your Chrome…",
    manageChrome: "Manage…",
    switchedToChrome: "Agents now use your Chrome",
    switchedToBuiltin: "Agents now use the built-in browser",
    backendHosted: "Chrome on this machine",
    switchedToHosted: "Agents now use the Chrome on this machine",
    useHosted: "Use the Chrome on this machine",
    hostedPageInput: (title: string): string =>
      title !== "" ? `Keyboard input for the page: ${title}` : "Keyboard input for the page",
    hostedReading: "Checking the browser…",
    hostedConnecting: "Connecting to the page…",
    hostedReconnecting: "Reconnecting…",
    hostedViewLostTitle: "The picture of this page was lost",
    hostedViewLostBody:
      "The page is still open on the machine; the connection that shows it here keeps ending.",
    hostedNavFailed: (reason: string): string => `The page did not take that: ${reason}`,
    hostedNoTabsTitle: "No page open yet",
    hostedNoTabsBody:
      "Pages an agent opens in the Chrome on this machine appear here. You see what it sees, and can click and type in them.",
    hostedNotOfferedTitle: "No browser on this machine",
    hostedNotOfferedHere: "This server does not run a Chrome of its own.",
    hostedNotOfferedMachine:
      "The machine this conversation's workspace is on could not be asked for its browser, or its PenguinHarness is too old to run one. Check that the machine is connected and up to date.",
    hostedNotChosenTitle: "Agents here use another browser",
    hostedNotChosenBody:
      "Switch to the Chrome on this machine to see and use the pages agents open from this workspace.",
    hostedNoChromeTitle: "No Chrome on this machine",
    hostedNoChromeBody:
      "Install Google Chrome or Chromium on the machine this workspace is on, or have an administrator set the path of one in the browser's settings. PenguinHarness never downloads a browser.",
    hostedLaunchFailedTitle: "Chrome did not start on this machine",
    hostedLaunchFailedBody:
      "Fix what Chrome reported above on that machine (it does not start as root, or without its system libraries), then try again.",
    hostedTryAgain: "Try again",
    hostedCheckAgain: "Check again",
    switchRefused: "An agent is using the browser; switch once it is done",
    switchFailed: (reason: string): string => `Could not switch the browser: ${reason}`,
    chromeTabCard: "This tab is open in your Chrome",
    showInChrome: "Show in Chrome",
    chromeNoTabsTitle: "No agent tabs in your Chrome yet",
    chromeNoTabsBody: "Pages an agent opens appear in Chrome's Penguin tab group.",
    chromeDisconnectedTitle: "Chrome is not connected",
    chromeDisconnectedBody: (name: string | null): string =>
      name !== null
        ? `${name} is not connected to this server right now.`
        : "Your paired Chrome is not connected to this server right now.",
    reconnectHelp: "Reconnect help",
    reconnectOpen:
      "Open Chrome and check that the PenguinHarness Browser extension is turned on in chrome://extensions.",
    reconnectResume:
      "Click the extension's icon in the toolbar; if it says it is paused, choose Resume.",
    reconnectPair:
      "If the server's address changed, or the server was removed in the extension, pair it again.",
    chromeDisabledTitle: "Chrome connections are off",
    chromeDisabledBody: "An admin of this server has turned off Chrome extension connections.",
    chromeUnpairedIntro:
      "Install the PenguinHarness Browser extension and pair it, and agents can open and work in pages in your own Chrome, signed in as you are there.",
    pairTitle: "Connect your Chrome",
    pairStepInstall:
      "Install the extension and pin it to the toolbar. The Chrome Web Store is the recommended source: Chrome keeps the extension up to date.",
    pairStore: "Open the Chrome Web Store",
    pairStepInstallZip:
      "If the store does not open, download the zip and unzip it instead. In chrome://extensions, turn on Developer mode, choose Load unpacked and pick the unzipped folder.",
    pairDownload: "Download the extension (zip)",
    pairStepOpen:
      "Click the PenguinHarness Browser icon in the toolbar and choose Settings to open its pairing page.",
    pairStepPaste: "Paste the server address and the pairing code below, and choose Connect.",
    pairServer: "Server address",
    pairCode: "Pairing code",
    pairCodeExpiry: (time: string): string => `Works once, until ${time}`,
    pairCodeExpired: "This code has expired",
    pairNewCode: "New code",
    pairCodeFailed: (reason: string): string => `Could not create a pairing code: ${reason}`,
    pairWaiting: "Waiting for Chrome…",
    pairConnected: "Connected",
    importTitle: "Import from browser",
    importIntro:
      "Copies sign-ins into this Project’s browser storage and history into the built-in browser. Other Projects’ sign-ins and the source browser stay unchanged.",
    importLoading: "Looking for browsers…",
    importNone: "No browser to import from was found on this computer.",
    importSourcesFailed: (reason: string): string => `Could not list the browsers: ${reason}`,
    importSource: "Import from",
    importWhat: "What to import",
    importCookies: "Cookies and sign-ins",
    importHistory: "History",
    importDomains: "Only these sites",
    importDomainsHint:
      "Comma separated, for example amazon.com, github.com. Leave empty to import every site.",
    importDomainsPlaceholder: "amazon.com, github.com",
    importKeychainNote: "Your Mac may ask for Keychain access.",
    importRun: "Import",
    importRunning: "Importing…",
    importDone: "Done",
    importCookiesResult: (c: {
      found: number;
      imported: number;
      skipped: number;
      failed: number;
    }): string =>
      `Cookies: ${c.imported} of ${c.found} imported` +
      (c.skipped > 0 ? `, ${c.skipped} skipped` : "") +
      (c.failed > 0 ? `, ${c.failed} failed` : ""),
    importHistoryResult: (h: { found: number; imported: number }): string =>
      `History: ${h.imported} of ${h.found} entries imported`,
    importSkip: ({ reason, count: n }, browser) => {
      switch (reason) {
        case "app_bound":
          return `${n} protected by ${browser}'s app-bound encryption, which only ${browser} itself can read.`;
        case "dpapi":
          return `${n} whose key Windows would not unlock.`;
        case "keychain":
          return `${n} whose key the Keychain did not release; allow the access when macOS asks, then import again.`;
        case "keyring":
          return `${n} whose key the desktop keyring could not provide.`;
        case "undecryptable":
          return `${n} that could not be decrypted.`;
        case "partitioned":
          return `${n} partitioned to a single site or container.`;
        case "expired":
          return `${n} expired.`;
      }
    },
    importNote: (note, browser) => {
      const store = (which: "cookies" | "history") =>
        which === "cookies" ? "cookie store" : "history";
      switch (note.code) {
        case "no_cookie_store":
          return "This profile has no cookie store.";
        case "no_history":
          return "This source has no history to import.";
        case "store_busy":
          return `${browser} is holding its ${store(note.store)} open; close ${browser} and import again.`;
        case "store_unreadable":
          return `The ${store(note.store)} of ${browser} could not be read.`;
        case "cookies_not_set":
          return (
            `${note.count} cookies could not be set in the built-in browser` +
            (note.errors.length > 0 ? `: ${note.errors.join("; ")}` : ".")
          );
      }
    },
    importExtensionGroup: "Through the Chrome extension",
    importExtensionHint:
      "Reads the cookies of the Chrome profile the extension runs in; Chrome asks you to allow it first.",
    importWaitingChrome: "Waiting for Chrome…",
    importAppBoundHint: (route) =>
      route === "not_paired"
        ? "On Windows, only Chrome can read most of its cookies: connect your Chrome in Settings › Browser to import them through the extension, or sign in inside the Browser panel."
        : route === "disconnected"
          ? "On Windows, only Chrome can read most of its cookies: once your Chrome's PenguinHarness Browser extension is connected, import them through it, or sign in inside the Browser panel."
          : route === "connected"
            ? "On Windows, only Chrome can read most of its cookies; choose the Chrome extension below to import them through it."
            : "On Windows, only Chrome can read most of its cookies; sign in inside the Browser panel instead.",
    importAppBoundAdvice: (route) =>
      route === "connected"
        ? "Import again through the Chrome extension to bring them over, or sign in inside the Browser panel."
        : route === "not_paired"
          ? "Connect your Chrome in Settings › Browser to import them through the extension, or sign in inside the Browser panel."
          : route === "disconnected"
            ? "Once your Chrome's PenguinHarness Browser extension is connected, import them through it, or sign in inside the Browser panel."
            : "Sign in to those sites inside the Browser panel instead.",
    importUseExtension: "Import through the Chrome extension",
    importFailed: (reason: string): string => `Import failed: ${reason}`,
    clearTitle: "Clear browsing data",
    clearBody:
      "Cookies, cache and site storage are cleared for this Project; history is cleared across the built-in browser. This cannot be undone.",
    clearCookies: "Cookies and sign-ins",
    clearCache: "Cached images and files",
    clearStorage: "Site storage",
    clearHistory: "History",
    clearConfirm: "Clear",
    clearDone: "Browsing data cleared",
    clearFailed: (reason: string): string => `Could not clear the data: ${reason}`,
    homepageTitle: "Set homepage",
    homepageIntro: "New tabs and the Home button open this page.",
    homepageAddress: "Address",
    homepagePlaceholder: "example.com",
    homepageHintEmpty: "Leave empty for none; new tabs then open blank.",
    homepageHintOpens: (url: string): string => `Opens ${url}`,
    homepageUseCurrent: "Use current page",
    homepageClear: "Clear",
    homepageFailed: (reason: string): string => `Could not save the homepage: ${reason}`,
    crashedTitle: "This page crashed",
    crashedOutOfMemory: "It ran out of memory. Close tabs you no longer need, then reload it.",
    crashedBody: "Reload it to try again.",
    crashedTab: "The page crashed",
    load: {
      memory: (size: string, tabs: number): string =>
        `The browser is using ${size} across ${tabs} ${tabs === 1 ? "tab" : "tabs"}.`,
      lowSystemMemory: (percent: number): string =>
        `This computer is low on memory (${percent}% free).`,
      manyTabs: (tabs: number): string => `${tabs} tabs are open.`,
      advice: "Close tabs you no longer need.",
      join: (sentences: string[]): string => sentences.join(" "),
      heavyTab: (size: string): string => `Uses ${size} of memory`,
    },
  },

  browserSettings: {
    backend: "Browser agents use",
    backendInfo:
      "The built-in browser lives in the desktop app and keeps its own sign-ins. System Chrome is your own Chrome, where agents act only in the tabs they open and the tabs you hand them. Agents cannot switch it themselves.",
    paired: "Paired Chromes",
    pairedNone: "No Chrome is paired yet.",
    pairedLine: (version: string, seen: string | null): string =>
      seen === null
        ? `Extension ${version} · never connected`
        : `Extension ${version} · last seen ${seen}`,
    connected: "Connected",
    notConnected: "Not connected",
    revoke: "Revoke",
    revokeTitle: "Revoke this Chrome?",
    revokeBody: (name: string): string =>
      `Agents lose ${name}: it disconnects now, and it has to be paired again before agents can use it.`,
    revoked: (name: string): string => `Revoked ${name}`,
    revokeFailed: (reason: string): string => `Could not revoke it: ${reason}`,
    connectFirst: "Connect your Chrome",
    connectAnother: "Connect another Chrome",
    loadFailed: (reason: string): string => `Could not read the paired Chromes: ${reason}`,
    disabledNote: "An admin of this server has turned off Chrome extension connections.",
    allow: "Allow Chrome extension connections",
    offTitle: "Turn off Chrome extension connections?",
    offBody:
      "Every user's extension disconnects at once, and no agent on this server can use a Chrome. Pairings are kept: turn it back on and the extensions reconnect.",
    off: "Turn off",
  },

  archivedSessions: {
    search: "Search archived chats",
    sourceFilter: "Source",
    projectFilter: "Project",
    allSources: "All sources",
    allProjects: "All projects",
    count: (n: number): string => (n === 1 ? "1 chat" : `${n} chats`),
    selectAll: "Select all",
    deselectAll: "Deselect all",
    select: (title: string): string => `Select ${title}`,
    selected: (n: number): string => `${n} selected`,
    clearSelection: "Clear selection",
    moreGroups: (n: number): string => `More groups (${n})`,
    empty: "No archived chats",
    noMatches: "No matching chats",
    running: "Running",
    loadFailed: (reason: string): string => `Could not read the archived chats: ${reason}`,
    actionFailed: (reason: string): string => `That did not finish: ${reason}`,
    deleteTitle: (n: number): string => (n === 1 ? "Delete chat" : `Delete ${n} chats`),
    deleteConfirm: (n: number): string =>
      n === 1
        ? "Delete this chat? Its messages and Trace will be removed permanently."
        : `Delete these ${n} chats? Their messages and Traces will be removed permanently.`,
    unreachable: (machines: string[]): string =>
      `These machines can't be reached right now, so their archived chats aren't listed: ${machines.join(", ")}`,
  },

  tracePanel: {
    empty: "No traces yet",
    emptyHint: "This session has not produced a Trace file yet",
    loadFailed: "Failed to load traces",
  },

  dashboard: {
    title: "Dashboard",
    /** The two counts, read beside their numbers: "3 running", "1 to review". */
    running: "running",
    pendingReview: "to review",
    /** The merged row of auto-created temporary Workspaces, as the sidebar groups them. */
    temporaryWorkspaces: "Temporary workspaces",
    empty: "Nothing is running",
    /** The empty state while a machine did not answer: this server has nothing, the rest is unknown. */
    emptyHere: "Nothing is running on this server",
    /** The same while this server is the one that did not answer: only the machines that did are known. */
    emptyAnswered: "Nothing is running on the machines that answered",
    emptyHint:
      "Workspaces with a Session running, or finished since you last opened it, appear here.",
    loadFailed: "Failed to load",
    silentMachines: (n: number) =>
      `${n} machine${n > 1 ? "s" : ""} did not answer — Sessions there are not counted. Connect to it on the Machines page.`,
    /** Tooltip on a row's count: it unfolds into the Sessions it counts. */
    toggleList: "Show or hide these Sessions",
  },

  settings: {
    language: "Language",
    languageInfo: "Interface language; can follow the browser.",
    /** Sidebar user-menu row opening the Settings dialog, and that dialog's title. */
    title: "Settings",
    browserTitle: "Browser",
    chromeExtensionTitle: "Chrome extension",
    chromeExtensionInfo:
      "When on, every user of this server can pair their own Chrome for agents to work in. When off, every extension disconnects; pairings are kept.",
    agentApiTitle: "Agent API",
    agentApiToggle: "Allow the Agent API",
    agentApiHint:
      "Off refuses every agent's API requests; per-agent switches, approval modes and keys are kept.",
    agentApiOffTitle: "Turn the Agent API off?",
    agentApiOffConfirm:
      "Every agent's API on this server refuses requests at once, and the programs calling them fail until it is on again. Per-agent switches, approval modes and keys are kept.",
    agentApiOff: "Turn off",
    /** Sidebar user-menu row, under the settings row, opening the dashboard page. */
    dashboard: "Dashboard",
    /** Rail headings: the viewer's own preferences vs. the whole server's. */
    groupPersonal: "Personal",
    groupServer: "Server",
    /** Personal pages of the settings dialog. */
    profile: "Profile",
    generalTitle: "General",
    appearanceTitle: "Appearance",
    shortcutsTitle: "Keyboard shortcuts",
    archivedTitle: "Archived chats",
    archivedInfo:
      "Chats that are not in the sidebar: the ones you archived, and the ones a program opened (the API, scheduled tasks, penguin run) until you unarchive them. An archived chat shows only its title and time; unarchived, it returns to the sidebar and later runs leave it there.",
    /** The Shortcuts page's "?": what follows the platform, where bindings live, and the browser's own claims. */
    shortcutsInfo:
      "Shortcuts follow the platform: ⌘ on macOS, Ctrl elsewhere. A change applies at once in every tab of this browser; the account's other browsers and the desktop app pick it up the next time they load. Bindings are stored per account and per platform, so a Mac and a Windows machine each keep their own. A browser tab cannot receive the chords the browser itself reserves (Ctrl+W / ⌘W, for example), so those work in the desktop app only; a chord the browser also uses (Ctrl+P / ⌘P prints) takes over that browser function in a browser tab. The list marks both.",
    accountTitle: "Account",
    /** Trace import: the two pickers' accessible names, the pick-a-file action, and its outcomes. */
    importTrace: "Import Trace",
    importTraceInfo:
      "Upload a .jsonl Trace exported from another install and it becomes a conversation of the chosen Agent. Both halves of the destination are picked here: the endpoint is per-Agent — a Trace file's own session_meta cannot name a local Agent, since its agent_state path belongs to the machine that exported it — and the Project is asked for because this dialog does not show which one is open, which also means a Trace can go to a Project other than the open one. Exporting happens in a conversation's Trace panel.",
    importTraceProject: "Import into project",
    importTraceAgent: "Import into agent",
    importTracePick: "Choose file",
    importTraceRunning: "Importing…",
    importTraceDone: (target: string) => `Trace imported into ${target}`,
    importTraceTooLarge: "The file exceeds the 14MB limit.",
    /** Admin-only sub-page (server-global); its explanation is disclosed at the pane heading. */
    proxyTitle: "Proxy options",
    proxyInfo:
      "Server-global, and in force the moment it is saved — nothing to restart. Loopback " +
      "addresses always go direct. The reachability test sends one credential-free GET to each " +
      "address listed below and measures this server's own outbound hop: any HTTP answer counts " +
      "as reachable, 401 and 403 included — a refused credential still proves DNS, TCP and TLS " +
      "all completed — while unreachable means the transport itself failed. It measures the " +
      "saved settings, since only a save rebuilds the outbound dispatcher; that is why the test " +
      "sits below Save, and why an edited address has to be saved before testing. Results " +
      "appear one by one, each as soon as its own answer arrives.",
    /** The two switches: the server's own outbound traffic / agent command subprocess environments. */
    proxyForApp: "Application uses the proxy",
    proxyForAgent: "Agent environment uses the proxy",
    /** The shared explicit proxy address (empty = follow the proxy environment variables). */
    proxyAddress: "Proxy address",
    proxyAddressPlaceholder: "Empty = follow system proxy",
    /** Under the two switches while the address has unsaved edits: they act on the saved address. */
    saveProxyAddressFirst: "Save the proxy address first",
    /** Reachability test: the block's heading, and its button at rest and while probing. */
    proxyProbe: "Reachability test",
    proxyProbeRun: "Test",
    proxyProbeRunning: "Testing…",
    /** A provider answered: the latency IS the result, so this is the only visible text. */
    proxyProbeLatency: (ms: number): string => `${ms} ms`,
    /** The same verdict in words, read out beside the number — a bare figure does not say "reachable". */
    proxyProbeReachableState: "Reachable",
    /** Listed but not yet measured: an absence, not a verdict. */
    proxyProbeIdle: "Not tested",
    /** A provider did not answer: the transport fault, each naming the state in words. */
    proxyProbeFailure: {
      timeout: "Timed out",
      dns: "DNS lookup failed",
      refused: "Connection refused",
      tls: "TLS handshake failed",
      network: "Unreachable",
    },
    /** Admin-only sub-page (server-global): the options loaded plugins declare. */
    pluginsTitle: "Plugins",
    /** An enum option this machine cannot honour, listed greyed out. */
    pluginOptionUnavailable: (title: string, reason: string) =>
      `${title} (not supported: ${reason})`,
    /** A switch one of whose positions this machine cannot honour, under the switch. */
    pluginPositionUnavailable: (position: string, reason: string) =>
      `${position} is not supported here: ${reason}`,
    /** A list field's editor: the row buttons and the add row. */
    pluginListMoveUp: "Move up",
    pluginListMoveDown: "Move down",
    pluginListRemove: "Remove",
    pluginListAdd: "Add",
    pluginPositionOn: "On",
    pluginPositionOff: "Off",
    pluginsInfo:
      "Below the switch: the options each loaded plugin declares in its package, drawn from the plugin's own schema. Server-global, like the plugins themselves; a save reaches the plugin at once, nothing to restart. A plugin that declares no options has no form here. The switch only changes what this browser lists on the Plugins page.",
    /** The page's own switch, above the server's cards: a display preference of this browser. */
    pluginsIncompatibleOnly: "Show only incompatible plugins",
    /** A secret field with a stored value: submitting it empty keeps the stored one. */
    pluginSecretKeepHint: "Leave empty to keep the saved value",
    pluginSecretClear: "Clear stored value",
    /** The Plugins settings page's machine picker: each server keeps its own plugin settings. */
    pluginConfigMachine: "Machine",
    /** A plugin group's action: it runs once on the picked machine, and only the plugin knows what it does. */
    pluginActionTitle: "Run plugin action",
    pluginActionRun: "Run",
    /** `machine` is the picked machine's name, null for this server. */
    pluginActionConfirm: (action: string, machine: string | null): string =>
      `Run "${action}" on ${machine ?? "this server"}? It runs on that machine right away; what it does is up to the plugin.`,
    /** Under a number field whose box does not parse; the save is not sent. */
    pluginFieldNotNumber: "Must be a number",
    sharingTitle: "Sharing",
    sharingInfo:
      "Publish an Agent's definition (system config, prompt, skills, tools, workflows) as a GitHub gist, or install one from a gist. Publishing needs a GitHub token with the gist scope, kept by the server; installing a public gist needs none.",
    sharingDesc:
      "The server publishes as the `gh` CLI logged in on its machine when there is one; this token is the fallback. It is write-only: the page shows whether one is stored, never the value.",
    githubToken: "GitHub token",
    githubTokenHint:
      "Needs the gist scope (fine-grained token: Gists → Read and write). Leaving it empty and saving changes nothing.",
    githubTokenStored: "A token is stored.",
    githubTokenMissing: "No token yet: Agents can be installed from a gist, but not published.",
    githubTokenReplace: "Enter a new token to replace it",
    githubTokenClear: "Clear token",
    uploadsTitle: "Uploads",
    /** The compression switch and the size above which it applies. */
    imageCompression: "Compress large images",
    imageCompressionOverMb: "Compress images larger than (MB)",
    /** Accepted range: read while typing, so it stays under the field. */
    imageCompressionOverMbHint: (min: number, max: number): string => `${min}–${max} MB`,
    /** What the page governs and what it does not — disclosed at the pane heading. */
    uploadsInfo: (count: number): string =>
      `An image over the threshold is resized and re-encoded in the browser before it is ` +
      `uploaded, so it costs less on every history page and every session resume; a smaller ` +
      `one, and any animated or vector image, is sent untouched. File attachments are never ` +
      `altered and have no size limit — a message may carry ${count} of them.`,
    /** The fold holding the fields a settings group marks advanced. */
    pluginAdvanced: "Advanced",
    /** A table cell its row does not let change, beside the lock mark. */
    pluginCellLocked: "Locked: this row keeps this value",
    pluginCellOn: "On",
    pluginCellOff: "Off",
    /** A table row's drag handle: what it moves, and how. */
    pluginTableMove: (row: string) => `Move ${row}`,
    pluginTableMoveHint: "Drag, or press the up and down arrow keys",
    /** The add button under an extensible table that names none of its own. */
    pluginTableAdd: "Add a row",
    /** After the chosen row's name (the sandbox's default preset): the row choice's title. */
    pluginTableChosenMarker: (title: string) => `(${title})`,
    /** A table row's "…" button: its accessible name and tooltip. */
    pluginTableRowMenu: (row: string) => `More actions: ${row}`,
    pluginTableRowMenuHint: "More actions",
    /** The row menu's items: make the row the chosen one, and delete a row an administrator added. */
    pluginTableChoose: "Set as default",
    pluginTableChosen: "Already the default",
    pluginTableDelete: "Delete",
    pluginTableDeleteChosen: "Set another row as default first",
    /** One line of a row's "?" that lists its values: a choice column's value, and what it does. */
    pluginTableRowValue: (column: string, value: string, does: string | undefined) =>
      does === undefined ? `${column}: ${value}` : `${column}: ${value}. ${does}`,
    /** Asked when the Sandbox switch is turned on and the machine has no sandbox backend. */
    sandboxBackendPrompt: {
      title: "Install an Agent Sandbox backend",
      body: (machine: string, pkgs: readonly string[]) =>
        `${machine} has no Agent Sandbox backend for its operating system, so new sessions cannot be confined yet. Install ${pkgs.join(" and ")} on the whole server, shared by every Project?` +
        (pkgs.length > 1 ? " Where both work, the one that confines more is used." : ""),
      cost: "Installing reloads the server's plugins, which stops the agent runs in progress in every Project. The switch stays on either way.",
      install: "Install",
      installing: "Installing…",
      later: "Not now",
      dontAsk: "Don't ask again for this machine",
      noProject: "Open a Project first: the backend is installed into the current Project.",
    },
    theme: "Theme",
    background: {
      title: "Background",
      info: "Saved to your account, so you also see it when you sign in on another browser or in the desktop app. PNG, JPEG or WebP images up to 20 MB. The higher the transparency, the fainter the image.",
      choose: "Choose image",
      replace: "Replace image",
      remove: "Remove",
      loading: "Loading…",
      preview: "Background preview",
      transparency: "Transparency",
      mode: "Display",
      modes: { cover: "Cover", contain: "Fit", tile: "Tile", original: "No scaling" },
      position: "Alignment",
      positions: {
        "left top": "Top left",
        "center top": "Top",
        "right top": "Top right",
        "left center": "Left",
        "center center": "Center",
        "right center": "Right",
        "left bottom": "Bottom left",
        "center bottom": "Bottom",
        "right bottom": "Bottom right",
      },
      fileError: "Choose a PNG, JPEG or WebP image up to 20 MB.",
      readError:
        "This image could not be read or is still too large after processing. Choose a smaller image.",
      storageError:
        "Could not save the background. Check this browser's local storage space or permissions.",
    },
    themeInfo:
      "The app's overall style: layout, lines, type and motion change with it; content and every other setting stay as they are.",
    themeNames: { github: "Primer", modern: "Frost", geek: "Console", doodle: "Doodle" },
    themePackFailed: (name: string, shown: string) =>
      `${name}'s stylesheet did not load; showing ${shown}.`,
    themePacks: {
      title: "Theme packs",
      versionLabel: (version: string) => `v${version}`,
      idHint: (id: string) => `id: ${id}`,
      base: { root: "Base", modern: "On Frost", foundation: "Standalone" },
      baseHint: {
        root: "Every other pack builds on Frost: a token or recipe a pack leaves out shows Frost's.",
        modern: "Takes Frost's values and hook recipes, and changes only what it declares.",
        foundation: "Falls back to Frost's values, without Frost's hook recipes.",
      },
      newerApi: "Needs a newer version",
      newerApiHint:
        "This pack was written for a newer version of the app; update the app to pick it.",
      export: "Export",
      exportLabel: (name: string) => `Export the theme pack ${name}`,
      remove: "Remove",
      removeLabel: (name: string) => `Remove the theme pack ${name}`,
      importTitle: "Import a theme pack",
      importHint: "A .zip file, up to 16 MB.",
      importPick: "Choose file…",
      importing: "Importing…",
      adminOnly: "Only an admin can import or remove theme packs.",
      tooLarge: "A theme pack can be at most 16 MB.",
      invalid: (where: string, reason: string) =>
        `The theme pack did not pass the checks: ${where}: ${reason}`,
      imported: (name: string) => `Imported ${name}. Pick it under Theme.`,
      replaced: (name: string) => `Replaced ${name}.`,
      replaceTitle: (name: string) => `Replace the installed ${name}?`,
      replaceBody: (name: string) =>
        `Replace the installed ${name}? This server already has a pack with this id; every account that picked it gets the version you are importing.`,
      replace: "Replace",
      removeTitle: (name: string) => `Remove the theme pack ${name}?`,
      removeBody: (name: string) =>
        `Remove the theme pack ${name}? Accounts that picked it switch to Frost, and switch back when a pack with the same id is imported again.`,
      removed: (name: string) => `Removed ${name}.`,
    },
    colorMode: "Mode",
    colorModeInfo: "Light or dark look of the app.",
    themeLight: "Light",
    themeDark: "Dark",
    followSystem: "System",
    terminalTheme: "Terminal theme",
    terminalThemeInfo: "Colors of the terminal panel; follows the app theme by default.",
    followAppTheme: "App",
    langZh: "中文",
    langEn: "English",
    fontSize: "Font size",
    fontSizeInfo: "Overall interface font size.",
    textSizeNames: { xs: "XS", s: "S", m: "M", l: "L", xl: "XL" },
    fonts: "Fonts",
    fontsInfo:
      "The face for Latin text and the face for CJK text, each following the theme by default. Code and other monospaced text always keep the theme's monospaced face.",
    fontLatin: "Latin",
    fontCjk: "CJK",
    fontFollowTheme: "Theme's own",
    fontSystem: "System font",
    accent: "Accent",
    accentInfo:
      "Interface accent color. Each theme offers its own set; after a theme change, a color the new theme does not offer shows as the theme's own until you return.",
    launcher: "Shortcuts launcher",
    launcherInfo:
      "The round button floating on the conversation's right edge that fans out shortcuts to the workbench's panels and the terminal. Turning it off here removes it; the fan's \"Hide launcher\" entry does the same.",
    toolAliases: "Tool short names",
    activityDisplayMode: "Reasoning display",
    activityDisplayModeInfo:
      "Standard lists each step. Select one to see its details. Expanded shows all thoughts and tool details. Compact follows the current step and lets you page through the others.",
    activityDisplayStandard: "Standard",
    activityDisplayExpanded: "Expanded",
    activityDisplayCompact: "Compact",
    toolAliasesInfo:
      'Tool cards in a conversation name the built-in tools by a short alias: read_file reads as "read". Every other tool (MCP tools included) and the Trace viewer keep the tool\'s own name, and hovering a short name shows it.',
    notifications: "Task completion notifications",
    notificationsInfo:
      "Shows a system notification when a Task finishes while the window is hidden or unfocused; clicking it opens that Session. Turning this on asks the system for permission on the spot and shows a confirmation notification — the system asks once, never again after a refusal, and the only way back is its own notification settings.",
    notificationsDenied:
      "The system has denied notifications for this app. Allow them in your system notification settings, then turn this on again.",
    notificationsDismissed:
      "The permission prompt was closed without an answer, so notifications stay off. Turn this on again to ask once more.",
    notificationsUnsupported: "This browser does not support system notifications.",
    notificationsNotAllowedHere:
      "You turned notifications on elsewhere, but this browser can't show them yet. Turn this on, then choose Allow when your browser asks.",
    trayIcon: "Tray icon",
    trayIconInfo:
      "The desktop app keeps an icon in the system tray — the Windows notification area, the macOS menu bar, the Linux tray — for as long as it runs: click it to come back to the window, right-click it to start a session or quit. On by default; turning it off removes the icon at once, no restart, and closing the window then no longer hides it, so the app stays in the Dock on macOS and quits on Windows and Linux.",
    currencyInfo: "Display currency for prices; storage is always USD.",
    changePasswordInfo: "Change this account's sign-in password.",
    /** Personal company-mode switch (general page) and the admin master switch (its own server page). */
    /** Telemetry master switch (general page, admin only; PRFC-0008). */
    telemetry: "Telemetry",
    telemetryInfo:
      "Performance data for people and Agents to analyze. When on, the server and the browser record non-sensitive data into an in-memory buffer: view it in the cost center's Performance panel, or let an Agent read it through the API or the CLI. The data never leaves this machine and is never written to disk.",
    companyModeTitle: "Company mode",
    companyModePersonal: "Company mode",
    companyModePersonalInfo:
      "Off only hides your own mode switch; organizations keep running. The admin master switch sits under Server.",
    companyModeServer: "Enable company mode",
    /** Asked before the master switch goes off (turning it on does not ask). */
    companyModeOffTitle: "Turn off company mode",
    companyModeOff: "Turn off",
    companyModeOffBody:
      "Turn off company mode? The organization scheduler stops for the whole server, nobody can open organization pages, and triggers missed meanwhile are not run when it comes back on. Organizations on disk are untouched.",
    companyModeServerInfo:
      "The server-wide master switch, off until an admin turns it on here. Off stops the organization scheduler and every organization route and hides the mode switch for everyone. Organizations on disk are untouched, and turning it back on backfills no missed trigger. Beta: it may be unstable; please report what you hit.",
    accentNames: {
      neutral: "Theme's own",
      forest: "Forest",
      blue: "Blue",
      green: "Green",
      violet: "Violet",
      rose: "Rose",
      amber: "Amber",
      ocean: "Ocean",
      clay: "Clay",
      plum: "Plum",
      honey: "Honey",
      slate: "Slate",
      phosphor: "Phosphor",
      cyan: "Cyan",
      magenta: "Magenta",
      gold: "Gold",
      cobalt: "Cobalt",
      orange: "Orange",
      ink: "Ink",
      marker: "Marker",
      ballpoint: "Ballpoint",
      grass: "Grass",
      crayon: "Crayon",
      grape: "Grape",
    } satisfies Record<AccentChoice, string> as Record<string, string>,
  },

  commandPalette: {
    title: "Command Palette",
    placeholder: "Type to filter commands…",
    noResults: "No matching commands",
    /** Footer of the palette; `toggle` is the formatted palette.toggle chord, null while unbound. */
    hint: (toggle: string | null): string =>
      toggle === null
        ? "↑↓ to select · Enter to run"
        : `${toggle} to toggle · ↑↓ to select · Enter to run`,
    harnessHistory: "Harness history",
    /** Drawn while the completion's sources are still answering the typed session-id prefix. */
    pending: "Finding sessions…",
    newWindow: "New Window",
    installCli: "Install 'penguin' command…",
    checkUpdates: "Check for desktop updates…",
    checkingUpdates: "Checking for updates…",
    openDevTools: "Open DevTools",
    projectOnGitHub: "Project on GitHub",
    newWindow: "New Window",
  },
  rescue: {
    title: "Something broke the page",
    desc: "A page threw an error while rendering, and the app cannot go on drawing it. Reload, or reload without what the server contributes (pages from plugins and the like); to roll the harness version back, open the harness history.",
    reload: "Reload",
    reloadSafe: "Reload without contributions",
    safeNote:
      "Safe mode is already on: every server contribution was skipped, so this error comes from the app itself.",
    paletteHint: (palette: string | null): string =>
      palette === null
        ? "The command palette still works."
        : `Press ${palette} to open the command palette.`,
    marker: "Safe mode: server contributions are off",
    leave: "Leave safe mode",
    enterAction: "Enter safe mode (skip server contributions)",
    leaveAction: "Leave safe mode (load server contributions)",
  },
  modelPicker: {
    groups: "Model groups",
    hideModelsWithoutKey: "Hide models without a key",
    hint: (mod: string): string => `←→ groups / models · ${mod}1–9 jump to a group`,
  },
  workbenches: {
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

    tabsLabel: "Chat and workbenches",
    chatTab: "Chat",
    brokenMark: "The current files failed to load",
    reload: "Reload",
    reloading: "Reloading…",
    history: "History",
    loadError: "Load error",
    loadingHistory: "Loading history…",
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
    fillApp: "Fill the app",
    /** `palette` is the formatted palette.toggle chord, null while unbound. */
    fillAppHint: (palette: string | null): string =>
      palette === null
        ? "Show this page as the whole app; the command palette is the way to leave"
        : `Show this page as the whole app; ${palette} opens the command palette to leave`,
    exitFullPage: "Exit full page (back to workbench)",
    exitFullPageButton: "Exit full screen",
    exitBallTuck: "Tuck to the edge",
    exitBallShow: "Show the exit button",
    retryHistory: "Retry",
    exitHint: (palette: string | null): string =>
      palette === null
        ? "Open the command palette to get back to the workbench."
        : `Press ${palette} for the command palette to get back to the workbench.`,
    noSuchPage: "This workbench does not exist or has no page.",
    removeConfirm:
      "Delete this workbench and its data? Its past versions will no longer be listed.",
    removeYes: "Remove",
    removing: "Removing…",
    removeNo: "Keep",
    importTitle: "Import workbench",
    importChatTitle: "Recommended: import it by chatting with the agent",
    importChatWhy:
      "The agent reads the source in full, reviews its pages and server code, then installs the workbench on this agent and reloads it — more reliable than a bare upload.",
    importSourceLabel: "Workbench source",
    importSourceHint:
      "A web page / GitHub repo or directory / local path / an install command from another ecosystem / a description",
    importSourcePlaceholder: "https://…, a git repo, /path/to/workbench, or a description",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<source>",
    importPromptLabel: "Prompt to send to the agent (preview)",
    /** Per-source lead sentence of the generated import prompt; composed with importPromptTail by buildWorkbenchImportPrompt (features/agents/workbench-import.ts). */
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
    /** The fixed tail joined after the lead (features/agents/workbench-import.ts): the review step, the package layout and the install target, named by Project and Agent id. */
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
    exportWorkbench: "Export",
    /** Whether the workbench has a shortcut in the App Center: the words beside the row's switch (which flip it too), its accessible name with the title, and the More menu's checkable row. */
    showInAppCenter: "Show in the App Center",
    /** The switch's words' tooltip: what showing in the App Center means, and what the switch writes. */
    showInAppCenterHint:
      "When on, this workbench appears as an app on the App Center page: every member of the Project sees its icon there and opens it with one click, without starting a chat first. Turning it off only takes the shortcut off the App Center; the workbench, its data and its versions are untouched. Flipping the switch rewrites penguin.appCenter.show in the workbench's package.json and is recorded as a version.",
    /** The More menu's checkable row: whether the workbench is listed in its Agent's sidebar (a marker the installation keeps, shared by every member). */
    showInSidebar: "Show in the sidebar",
    /** The row's text button: opens the workbench beside a new chat. */
    openAction: "Open",
    /** The row's "⋯" button, which holds its other actions. */
    more: "More",
    /** The More menu's row that lists the recorded versions. */
    historyAction: "Version history",
    /** The full page's way out when it was opened from the App Center. */
    exitToAppCenter: "Exit full page (back to the App Center)",
  },
  appCenter: {
    title: "App Center",
    loading: "Loading…",
    emptyTitle: "The App Center is empty",
    empty:
      "A workbench is a page an agent hosts beside the chat, and it can also open full page. A workbench an agent creates appears here once it loads; to keep one off, turn off “Show in the App Center” on its row in the agent's settings.",
    /** A tile whose current files failed to load: it still opens, and its menu shows the error. */
    broken: "Failed to load",
    /** A tile whose app is still being built: it opens once the build is done. */
    building: "Building",
    /** A tile's hint: its whole title and the Agent that owns it. */
    tileTip: (title: string, agent: string) => `${title}, from ${agent}`,
    buildingTip: (title: string, agent: string) =>
      `${title}, from ${agent}. Building; it opens once the build is done`,
    failedTip: (title: string, agent: string) =>
      `${title}, from ${agent}. Failed to load; its menu shows the error`,
    /** A tile's accessible name: the title it shows, then its Agent and, when it has one, its state. */
    tileName: (title: string, agent: string, state: string | null) =>
      state === null ? `${title}, ${agent}` : `${title}, ${agent}, ${state}`,
    folderTip: (name: string, count: number) => `${name}, ${count} ${count === 1 ? "app" : "apps"}`,
    folderName: (name: string, count: number) =>
      `${name}, folder, ${count} ${count === 1 ? "app" : "apps"}`,
    /** The name a new folder is given: two tiles dropped together, or the dialog's starting name. */
    newFolder: "New folder",
    /** The page header's button that opens the new-folder dialog. */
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
      newFolderWith: "Into a new folder with",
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
    windowClose: "Close, back to the App Center",
    windowFullScreen: "Open full screen",
    /** Machines whose apps could not be read just now: what they last showed stays on the grid. */
    machinesOffline: (names: string) =>
      `Currently unreachable: ${names}. Cached items are still visible.`,
    aiCreateTitle: "Create an app with AI",
    aiCreateDescription: "The agent you pick builds a workbench and puts it in the App Center.",
    aiCreatePlaceholder: "Describe the app you want, such as a board for daily to-dos",
    /** The fixed instruction after the user's draft: a Workbench of the Agent's own, shown here. */
    aiCreateTail:
      "Build it as a workbench of your own, not as a separate project: settle the interface with the web-design Skill, then write it and check that it loads with the penguin-plugin Skill. In its package.json, set penguin.appCenter.show to true so it appears in the App Center. Tell me its name when you are done.",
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
  harnessHistory: {
    title: "Harness history",
    pageDesc:
      "Every harness version this server committed through a hot update, newest first, and what each push changed in the module tree and its interfaces.",
    loading: "Loading…",
    empty: "No harness has been pushed to this server yet.",
    current: "current",
    noProvenance: "(no provenance recorded)",
    pushedAt: "Committed",
    bundles: "Bundles",
    table: "Interface table",
    tableCounts: (nodes: number, interfaces: number, types: number) =>
      `${nodes} nodes · ${interfaces} interfaces · ${types} types`,
    noTable: "This push carried no interface table.",
    noTableShort: "no table",
    changesSince: (previous: string) => `Changes since ${previous}`,
    changesFirst: "Changes (first recorded table)",
    noChanges: "No interface or tree changes.",
    nodes: (n: number) => `Nodes (${n})`,
    interfaces: (n: number) => `Interfaces (${n})`,
    typesSummary: (added: number, removed: number, changed: number) =>
      `Data types: ${added} added, ${removed} removed, ${changed} changed`,
    change: { added: "added", removed: "removed", changed: "changed" },
    rollback: "Roll back to this version",
    rollbackConfirm: "Push this version back and swap now?",
    rollbackYes: "Roll back",
    rollbackPushing: "Pushing… the server swaps when it lands.",
    rollbackTimeout: "The server did not report the swap in time; check the history.",
    notKept: "Artifacts of this version were not kept; it cannot be pushed back.",
    viewChanges: "Changes",
    viewTree: "Module tree",
    kind: { group: "group", module: "module", component: "component" },
    expand: "Expand",
    collapse: "Collapse",
    extensionSlot: "+ extension modules",
    ownProvision: "own",
    pickNode: "Pick a node to see what it requires and provides.",
    requires: "requires",
    provides: "provides",
    contributes: "contributes",
    children: "children",
    exports: "exports",
    methods: "methods",
    fields: "fields",
    slots: "slots",
  },
  /** The App info dialog, opened from the avatar menu: identity, links, update, release notes, credits. */
  appInfo: {
    title: "About PenguinHarness",
    /** The avatar-menu row. */
    menuEntry: "About",
    /** The muted labels before the two addresses the identity block links to. */
    homepage: "Homepage",
    repository: "GitHub",
    /** Read after a link out of the app: the glyph that shows it is decorative. */
    opensInNewTab: "opens in a new tab",
    releaseNotes: "What's new",
    /** The fold under the newest release note, holding the rest; `n` = how many. */
    earlierVersions: (n: number) => `Earlier versions (${n})`,
    /** Pill on the release-notes entry of the running version. */
    current: "Current",
    credits: "Credits",
    copyright: "© 2026 Prism Shadow · Open source under Apache-2.0",
    /** Disclosure row that expands the font and icon credits. */
    licenses: "Font and icon licenses",
    // —— the credit lists: the bundled fonts and the icon families, each with its licence ——
    creditsThemes: "Used by",
    creditsNoTheme: "Not a theme's default",
    creditsLicense: "License",
    creditsSource: "Source",
    creditsLicenseText: "Full license text",
    creditsFonts: "Fonts",
    creditsIcons: "Icons",
  },
  /**
   * The software-update flow (lib/update-flow.ts): the App info dialog's update section for
   * both the server release and the desktop client, the account-menu row's status line, the
   * version-line badge, and the toasts for outcomes that land while the dialog is closed. Null
   * version = the backend named none.
   */
  update: {
    /** Version-line date label; `date` is formatMonthDay output, e.g. "Last updated Jul 26". */
    lastUpdated: (date: string) => `Last updated ${date}`,
    /** The version line's superscript, a button into the App info dialog; the other two follow the flow. */
    newVersionBadge: "New version available",
    badgeDownloading: "Downloading update",
    badgeReady: "Restart to update",
    /** A release offered: the row's status line and the avatar badges' sentence. */
    newVersion: (v: string) => `New version v${v} available`,
    /** A release downloaded / installed and waiting for the restart: the row's status line and the badges' sentence. */
    restartToUpdate: (v: string | null) =>
      v !== null ? `Restart to update to v${v}` : "Restart to finish updating",
    /** The combined wording for an anchor covering several update trails at once. */
    updatesAvailable: "Updates available",
    /** The update section's button that forces a fresh check. */
    checkNow: "Check for updates",
    // —— the account-menu row's status line ——
    checking: "Checking…",
    rowDownloading: (v: string | null, percent: number | null) =>
      `Downloading${v !== null ? ` v${v}` : " update"}${percent !== null ? ` ${percent}%` : "…"}`,
    rowRestarting: "Restarting…",
    // —— the App info dialog's update section ——
    title: "Software Update",
    unresponsiveHint:
      "If the automatic update stops responding, restart manually or download the installer from the official website and reinstall.",
    checkingBody: "Checking for updates…",
    /** Nothing is known yet: no check has answered since the page loaded. */
    notChecked: "Not checked yet",
    upToDate: "You're on the latest version",
    checkFailed: "Update check failed — try again later",
    checkDisabled: "Update checks are disabled (PENGUIN_UPDATE_CHECK=off)",
    releaseNotes: "Release notes",
    openReleases: "Open the Releases page",
    /** What "download and update" does, per backend. */
    availableBodyRelease:
      "Downloads the latest release and installs it into the install directory on the server (the data directory is not touched). You can close this window while it downloads; restart the service afterwards to run it.",
    availableBodyClient:
      "Downloads the new version. You can close this window and keep working while it downloads; restart the app once it is ready to finish updating.",
    /** Shown to non-admins in place of the body above (they can read the notes but cannot run the update). */
    adminOnly: "Only an administrator can run the update from here.",
    downloadAndInstall: "Download and update",
    downloading: (v: string | null) =>
      v !== null ? `Downloading v${v}…` : "Downloading the update…",
    /** The progress bar's accessible name. */
    downloadProgress: "Download progress",
    /** The server job's stages, shown under the bar while it carries no percentage. */
    phaseResolving: "Resolving the release…",
    phaseDownloading: "Downloading the package…",
    phaseInstalling: "Verifying and installing…",
    ready: (v: string | null) => (v !== null ? `v${v} is ready` : "The update is ready"),
    readyBodyRelease:
      "Restart the service to run the new version. Running tasks will be interrupted; this page reloads once the service is back.",
    /** Mirrors the shell's native restart prompt: the interruption warning must not disappear on the web path. */
    readyBodyClient:
      "PenguinHarness will restart to finish updating. Running tasks will be interrupted.",
    /** Nothing supervises the server process (not started through penguin web / penguin server), so the restart is the user's. */
    readyBodyManual:
      "The new version is installed. This service is not supervised by penguin web or penguin server, so it cannot be restarted from here: re-run penguin web (or penguin server) in a terminal.",
    /** The shell was asked to restart into the downloaded build and this window is still here. */
    readyBodyManualClient:
      "PenguinHarness did not restart to finish the update. Try again, or quit PenguinHarness and open it again.",
    restartNow: "Restart and update",
    restarting: "Restarting…",
    restartingBodyRelease: "This page reloads once the service is back.",
    restartingBodyClient: "The app is about to restart.",
    failed: "Update failed",
    retry: "Retry",
    /** Why this install cannot update itself. */
    unsupportedDev: "A dev run does not update itself",
    unsupportedNonAppImage:
      "Only the AppImage build updates itself on Linux — update a package install through your package manager",
    unsupportedNotViaCli:
      "This service was not started through penguin web or penguin server, so it cannot be updated from here",
    unsupportedCli: "This install cannot be updated from the web UI",
    // —— toasts: outcomes that land while the dialog is closed ——
    foundNew: (v: string) => `New version v${v} found — open About to download it`,
    foundNewUnnamed: "New version found — open About to download it",
    readyToast: (v: string | null) =>
      v !== null ? `v${v} is ready — restart to update` : "The update is ready — restart to update",
    failedToast: "Update failed — open About for details",
    unsupportedToast: "This install cannot be updated from the web UI",
    /** The shell's own updater failure text — a failed download or signature check, not only a failed lookup. */
    clientUpdateFailed: (detail: string) => `Client update failed: ${detail}`,
    /** A download / restart request failed before the backend could act; `detail` is apiErrorText output. */
    requestFailed: (detail: string) => `Could not run the update action: ${detail}`,
    restartTimedOut:
      "The service has not come back — check penguin web's output in the terminal, then reload this page",
    restartTimedOutClient: "PenguinHarness did not restart — open About to try again",
  },

  /**
   * The four DISMISSIBLE badge trails (Agents / Skill library / model library / cost center),
   * the controls that clear them and the control that acts on all of one at once. The tooltip
   * sentences below are what each dot says; the page notice restates the same count in its own
   * `changes*` wording, since a block that can act needs to say what it would act on.
   */
  todo: {
    pluginUpdates: (n: number) => (n === 1 ? "1 plugin update" : `${n} plugin updates`),
    presetUpdates: (n: number) =>
      n === 1 ? "1 new preset model to add" : `${n} new preset models to add`,
    unexpectedErrors: (n: number) => (n === 1 ? "1 unexpected error" : `${n} unexpected errors`),
    /** Combined anchor whose trails are not all updates — an unexpected error is not one. */
    pending: "Something needs attention",
    /** Clears an update the user has decided not to take now (a later one raises the badge again). */
    dismiss: "Dismiss",
    /** The cost center's wording: nothing is being updated there, the errors are simply read. */
    markRead: "Mark as read",

    // —— The page notice's own line and its bulk action (the UI package's TodoNotice) ——

    /** The notice line on the trails whose objects are upgraded in place (Agents, Plugins). */
    changesUpgradable: (updated: number): string => `Changes detected: ${updated} to upgrade`,
    /** Updates every object the notice counts, behind the page's own confirmation. */
    updateNow: "Update now",
    /** Heading of the confirmation's list of exactly what the batch would write to. */
    willTouch: "This will touch:",
    /** Bulk kernel update confirmation; the body reuses agent.kernelUpdateConfirmBody verbatim. */
    agentsConfirmTitle: (n: number): string => `Update the kernel of ${n} agent(s)`,
    /** Bulk plugin update confirmation. Same warning as the per-plugin confirm, with no single subject. */
    pluginsConfirmTitle: (n: number): string => `Update ${n} plugin(s)`,
    pluginsConfirmBody:
      "Updating reinstalls the library copy over each agent's installed skill and hook files — any local edits are lost. Export a backup first if you need them.",
    /** Confirmation of adding the new presets; the body reuses models.syncNewPresetsHint verbatim. */
    modelsConfirmTitle: (n: number): string =>
      n === 1 ? "Add 1 new preset model" : `Add ${n} new preset models`,
    /** Every target of the batch was written. Counted in agents: both pages that use this
     * send one request per agent, and the partial-failure line below names agents too. */
    bulkDone: (ok: number): string => `${ok} agent${ok === 1 ? "" : "s"} updated`,
    /** Some targets were written and some were not — the failed ones are named, never just counted. */
    bulkPartial: (ok: number, failed: string): string =>
      `${ok} agent${ok === 1 ? "" : "s"} updated; these did not: ${failed}`,
    /** Separator between named targets in the two strings above. */
    listSeparator: ", ",
  },

  /** Task-completion notifications (window unfocused; opt-in, see lib/notification-pref). */
  notify: {
    enabledTitle: "System notifications enabled",
    enabledBody:
      "You will be notified here when a Task finishes while the window is in the background.",
    taskCompleteTitle: "Task completed",
    /** `session` is the Session title (defaultSessionTitle when unnamed). */
    taskCompleteBody: (session: string): string => `"${session}" has finished — click to view`,
  },

  find: {
    placeholder: "Find in this area…",
    next: "Next match",
    prev: "Previous match",
    close: "Close",
    caseSensitive: "Match case",
    /** Counter line when the query matches nothing. */
    noResults: "No results",
    regionConversation: "Conversation",
    regionSubagent: "Subagent",
    regionSessions: "Sessions",
    regionFiles: "Files",
    /** Scope button while the search is limited to one region: widen it to everything on screen. */
    scopeAll: "All areas",
    /** Scope button while searching everything: narrow it back to `region`. */
    scopeThisRegion: (region: string): string => `${region} only`,
    /** The region's own notice that it holds content this search could not reach. */
    loadMore: "Earlier content is not loaded",
    loadMoreAction: "Load and keep searching",
    /** `count` hits past the rows the result list shows. */
    moreRows: (count: number): string => `${count} more not shown`,
    /** Name of the aggregated result list (read out when it is announced). */
    resultsLabel: "Find results",
    outline: "Outline",
    inDocument: "Find in document",
    documentPlaceholder: "Find in document…",
  },

  datePicker: {
    locale: "en-US",
    pickDate: "Pick a date",
    pickTime: "Pick a time",
    pickDateTime: "Pick a date and time",
    pickRange: "Pick a date range",
    fieldName: (label: string, shown: string): string => `${label}: ${shown}`,
    today: "Today",
    clear: "Clear",
    previousMonth: "Previous month",
    nextMonth: "Next month",
    month: "Month",
    year: "Year",
    hour: "Hour",
    minute: "Minute",
    dayPeriod: "AM/PM",
    time: "Time",
    pickEnd: "Pick the end date",
    startDate: "Start date",
    endDate: "End date",
    cancel: "Cancel",
    confirm: "OK",
    rangeSeparator: " – ",
    done: "Done",
  },

  common: {
    save: "Save",
    cancel: "Cancel",
    close: "Close",
    create: "Create",
    delete: "Delete",
    edit: "Edit",
    settings: "Settings",
    confirm: "Confirm",
    /** Sole button of a dialog that only informs: it has nothing to confirm or cancel, so the label acknowledges rather than agrees (and does not repeat the header X's "close"). */
    gotIt: "Got it",
    loading: "Loading…",
    saved: "Saved",
    saving: "Saving…",
    /** Clicking save with nothing changed: an info toast instead of a silent no-op. */
    noChangesToSave: "No changes to save",
    /** Confirm-before-save dialog shared by the settings forms (writes go to server-side config files). */
    confirmSaveTitle: "Save changes",
    confirmSaveBody:
      "Save these changes? They will be written to the configuration files on the server.",
    /**
     * The one prompt every way of leaving a form with unsaved edits shows (the shared UI
     * package's UnsavedChangesHost): its accessible name, the question, the danger button that
     * discards and leaves, and the button that stays with the edits.
     */
    discardTitle: "Discard unsaved changes",
    discardBody: "Discard unsaved changes? What you typed will be lost.",
    discard: "Discard changes",
    keepEditing: "Keep editing",
    /** A page form's button beside Save: puts every field back to what is stored, without asking. */
    reset: "Reset",
    none: "(none)",
    retry: "Retry",
    unknownError: "Request failed, please try again later",
    requiredField: "This field is required",
    /** A menu row that copies what it acts on (the conversation's selection menu); the confirmation is `copied`. */
    copy: "Copy",
    copied: "Copied",
    /** Accessible name of the circled "?" that discloses a section or field explanation. */
    moreInfo: "More info",
    /** The same, named for what it explains — so the trigger never repeats the heading it sits in. */
    moreInfoAbout: (subject: string) => `More info: ${subject}`,
    /** The toast stack's name as a live region (the shared UI package's `Toaster`). */
    notifications: "Notifications",
    /** Read after a toast's text: pressing the toast dismisses it. */
    dismiss: "Dismiss",
    /** A pager's two steps, as their names and tooltips (the shared UI package's `Pager`). */
    previousPage: "Previous page",
    nextPage: "Next page",
    /** The handles on a resizable dialog's side and bottom borders (the shared UI package's `PagedDialog`). */
    resizeWidth: "Resize width",
    resizeHeight: "Resize height",
    name: "Name",
    username: "Username",
    role: "Role",
    actions: "Actions",
    created: "Created",
    cost: "Cost",
    time: "Time",
  },

  /**
   * The id field every create dialog with a semantic id wears (features/semantic-id): a Project's,
   * an Agent's, a Benchmark's, an organization's and a channel's.
   */
  semanticId: {
    /**
     * The id field's generate button — its label says who proposes the id, its tooltip says
     * what the proposal is derived from — and the clause the hint appends for it. The clause
     * carries its own leading separator: what joins two clauses is punctuation, and
     * punctuation belongs to the language.
     */
    generateIdLabel: "Generate with AI",
    generateId: "Generate an id from the name",
    idGenerateHint: "; you can also generate one from the display name",
    /** What the field says about the id a proposal just filled in (see id-suggest-notice.ts). */
    idSuggest: {
      /** Under an id transliterated from the name: quiet, because nothing went wrong. */
      fromName: "Transliterated from the name",
      /** Under a placeholder id: it names nothing, so it says why and asks for a real name. */
      placeholder: (reason: string): string =>
        `The model gave no usable id (${reason}); a placeholder was filled in — please change it to something meaningful`,
      /** Why the proposal fell through, keyed by the server's reason code. */
      reasons: {
        no_default_model: "no default model configured",
        model_failed: "the model request failed",
        unusable_answer: "the model's answer was unusable",
        no_ascii: "the name carries no ASCII to transliterate",
      },
      /** A reason a newer server named and this build does not know. */
      reasonUnknown: "reason unknown",
    },
  },

  auth: {
    usernameHint:
      "2–32 chars: starts with a lowercase letter; lowercase letters, digits and underscores only",
    password: "Password",
    passwordHint: "At least 8 characters",
    showPassword: "Show password",
    hidePassword: "Hide password",
    login: "Sign in",
    logout: "Sign out",
    /** The sign-out confirmation: dialog name and body. */
    logoutConfirmTitle: "Sign out?",
    logoutConfirmBody:
      "This ends your session here and returns to the login page. Running conversations keep going on the server.",
    admin: "Admin",
    defaultAdminNote:
      "First run: the server prints a first-login link in its startup output — open it to claim the built-in admin “admin” and set a password. No initial password exists to type here",
    /** Login footer line 2: the offline rescue for a forgotten admin password (other users ask the admin instead). */
    forgotAdminNote:
      "Forgot the admin password? Stop the server and run penguin server reset-admin-password; its next start prints a new first-login link — open it to set a new password",
    /** Dialog raised over the login form when the server refused a sign-in link (spent, expired, or never valid). */
    claimFailedTitle: "Sign-in link no longer works",
    /** Desktop deployment: the shell mints a fresh link every time it starts, so restarting it is the way back in. */
    claimFailedDesktop:
      "This one-time sign-in link has already been used or has expired. Restart the PenguinHarness desktop app to get a fresh link and be signed in automatically, or sign in with your username and password below.",
    /** Everywhere else: nobody at this browser can mint a link, so the way in is the form below or whoever runs the server. */
    claimFailedServer:
      "The first-login link stops working once the server has a password, and a restart replaces it with a new one. Sign in with your username and password below, or ask your administrator for a new sign-in link.",
  },

  /**
   * The Profile page of Settings, and the avatar/nickname it writes. Visible in every
   * session, the desktop shell's own window included: a profile needs no password to change.
   */
  profile: {
    /** Avatar row: its label, and the two actions beside the preview. */
    avatar: "Avatar",
    /** Disclosed by the "?" beside that label: when a picked image takes effect. */
    avatarInfo:
      "A picture takes effect as soon as you choose it — there is no separate Save for it. The nickname beside it is typed text, so it keeps a Save of its own.",
    cropAvatar: "Crop avatar",
    cropAvatarHint: "Drag to position, scroll or use the slider to zoom",
    cropZoom: "Zoom",
    useAvatar: "Use this",
    changeAvatar: "Change avatar",
    /**
     * Shared label of the two buttons that put a field back to what an account with nothing set
     * shows: the letter tile for the avatar, the username for the nickname. Neither deletes
     * anything the app cannot draw again, which is why it does not say "remove".
     */
    restoreDefault: "Restore default",
    /** The same, named for what it restores: two of these sit on one page. */
    restoreDefaultOf: (subject: string) => `Restore default: ${subject}`,
    /** Asked before the avatar's restore: the uploaded picture is deleted, unlike the nickname's. */
    avatarResetConfirm:
      "Restore the default avatar? The uploaded picture is deleted from the server; to use it again, upload it again.",
    /** The picked image could not be brought under the size limit even as JPEG. */
    avatarTooLarge: "That image is too large. Please pick a smaller one.",
    /** The picked file could not be decoded as an image at all. */
    avatarUnreadable: "That image could not be read. Please pick another file.",
    /** Nickname row: the field, and its length and blank-clears rule, disclosed by the "?" (user decision, 2026-10-03). */
    displayName: "Nickname",
    displayNameInfo: "1–32 characters; leave blank to clear",
    displayNamePlaceholder: "Blank shows the username",
  },

  account: {
    changePassword: "Change password",
    oldPassword: "Current password",
    oldPasswordHint:
      "The password this account currently signs in with — checked before the new one takes effect",
    newPassword: "New password",
    confirmPassword: "Confirm new password",
    passwordMismatch: "New passwords do not match",
    initialPasswordBanner: "This account is using its initial password. Please change it soon.",
    changeNow: "Change now",
  },

  admin: {
    users: "Users",
    roleAdmin: "Admin",
    roleUser: "User",
    createUser: "Add user",
    initialPassword: "Initial password",
    initialPasswordFlag: "initial password",
    defaultProjectNote: (id: string): string => `A default Project will be created: ${id}`,
    resetPassword: "Reset password",
    resetPasswordTitle: (u: string): string => `Reset password for ${u}`,
    resetPasswordNote:
      "All sign-in sessions of this user will be revoked; they must sign in with the new password",
    deleteUserTitle: (u: string): string => `Delete user ${u}`,
    deleteUserConfirm: (u: string): string =>
      `This deletes user ${u} and every Project they own (including data directories). This cannot be undone.`,
  },

  project: {
    switcher: "Project",
    create: "New Project",
    createTitle: "New Project",
    id: "Project id",
    idHint:
      "2–64 chars: starts with a lowercase letter; lowercase letters, digits and underscores only; cannot be changed later",
    idPrefixHint:
      "The id is prefixed with your username and a hyphen; append lowercase letters, digits or underscores; cannot be changed later",
    displayName: "Display name",
    /** Create dialog only: leaving the name empty falls back to the id. In Project settings the saved name cannot be blanked. */
    displayNameHint: "Leave empty to use the Project id as the name",
    settings: "Project settings",
    settingsTitle: "Project settings",
    members: "Members",
    addMember: "Add member",
    removeMember: "Remove",
    removeMemberTitle: "Remove member",
    removeMemberConfirm: (user: string): string =>
      `Remove ${user} from this Project? They lose access at once; you can add them back later.`,
    /** New-chat defaults section (Project settings): prefill for every new chat. */
    chatDefaultsTitle: "New chat defaults",
    chatDefaultsHint:
      "Prefilled defaults for every new chat: agent, working directory, approval mode, thinking level and default model.",
    chatDefaultsAgent: "Agent",
    chatDefaultsNotSet: "Not set",
    chatDefaultsApprovalNotSet: "Not set (defaults to allow all)",
    chatDefaultsThinkingNotSet: "Not set (follow the agent's config)",
    /** The model default is single-sourced with the Models page (the same default_model); this is just another entry point. */
    chatDefaultsModelHint: "Same default model as the Models page",
    /** Settings dialog tab rail. */
    settingsTabGeneral: "General",
    settingsTabMembers: "Members",
    settingsTabDefaults: "Defaults",
    settingsTabSecurity: "Security policy",
    projectIdLabel: "Project ID",
    deleteProjectDesc: "The project directory is removed recursively and cannot be recovered.",
    /** Security-policy page (Project settings): disclosed by the "?" beside the tab heading. */
    commandPolicyInfo:
      "The command text is normalized for whitespace and quoting, then matched against each enabled rule's regular expression. A hit on a Deny rule is refused outright and a hit on an Ask rule waits for a person's go-ahead, whatever the approval mode allows; a Deny hit wins over an Ask hit. It is an accident guardrail: a command assembled at run time is not covered.",
    commandPolicyEnable: "Enable policy",
    commandPolicyEnableDesc: "When off, no rule blocks anything.",
    commandPolicyRules: "Rules",
    commandPolicyRestore: "Restore defaults",
    /** Buffered like every edit (Save writes it), but it replaces the whole list in one click. */
    commandPolicyRestoreConfirm:
      "Restore the default rules? Every rule in the list, custom ones included, is replaced once you save.",
    commandPolicyAddRule: "Add rule",
    commandPolicyEditRule: "Edit",
    commandPolicyApplyRule: "Apply",
    commandPolicyEmpty: "No rules.",
    commandPolicyOn: "Enabled",
    commandPolicyOff: "Disabled",
    commandPolicyRuleName: "Name",
    commandPolicyRulePattern: "Regular expression",
    commandPolicyRuleDesc: "Description",
    commandPolicyRuleAction: "On a match",
    commandPolicyActionDeny: "Deny",
    commandPolicyActionAsk: "Ask",
    commandPolicyAskPill: "Asks first",
    commandPolicyAskPillHint:
      "A matching command runs only after a person allows it, whatever the approval mode.",
    commandPolicyInvalidPattern: "Invalid regular expression",
    /** The rule table's column titles where the editor's field labels would not fit. */
    commandPolicyColPattern: "Pattern",
    commandPolicyColEnabled: "Enabled",
    commandPolicyRuleSwitch: (name: string) => `Enable rule ${name}`,
    commandPolicyEditRuleNamed: (name: string) => `Edit rule ${name}`,
    commandPolicyDeleteRuleNamed: (name: string) => `Delete rule ${name}`,
    /** Save refused because the server cannot compile one rule's pattern; `reason` is the engine's own words. */
    commandPolicyPatternRejected: (name: string, reason: string) =>
      `Rule ${name}'s regular expression does not compile on the server (${reason}); its page is shown.`,
    commandPolicyPatternRejectedHint: (reason: string) =>
      `The server cannot compile this rule's regular expression: ${reason}. Edit or delete it, then save.`,
    /** A stored rule the server cannot compile: matching skips it. `reason` is the engine's own words. */
    commandPolicyRuleSkipped: (reason: string) =>
      `This server cannot compile this rule's regular expression (${reason}), so matching skips it and it blocks nothing. Edit or delete it.`,
    /** The row mark beside such a rule's name, as read aloud. */
    commandPolicyPatternMark: "Pattern does not compile",
    deleteProject: "Delete Project",
    deleteConfirm:
      "Delete this Project? Its directory will be removed recursively and cannot be recovered.",
    deleteLastForbidden:
      "This is the last Project on this account; create another Project before deleting it",
    deleteDefaultForbidden:
      "default_project is shared with the CLI and cannot be deleted from the web",
    noCredentialTitle: "No model credential configured",
    noCredentialBody:
      "The default model of this Project has no API key yet. Configure it on the Models page before chatting.",
    goToModels: "Go to Models",
    later: "Later",
  },

  /** The "Create with AI" kit (features/ai-create): the pair of create buttons, the prompt panel and the bridge into a new conversation with the Project's default agent. */
  aiCreate: {
    withAi: "Create with AI",
    manual: "Create manually",
    editInChat: "Edit in a new conversation",
    copyPrompt: "Copy prompt",
    examplesTitle: "Try an example",
    fullPrompt: "Full prompt",
    /** Who does the work, and where: the panel's lead line. */
    byAgent: (name: string): string => `Done by ${name} in a new conversation`,
    chooseAgent: "Agent that does the work",
    placeholder: "Describe what you want — the more specific, the better",
    /** Accessible name of the prompt box (it has no visible label). */
    promptLabel: "Prompt",
    noAgent: "This Project has no agent yet",
  },

  agent: {
    savedTakesEffect:
      "Saved. New conversations pick it up right away; running ones after their next compaction.",
    savedTakesEffectNow: "Saved. It takes effect immediately, including running conversations.",
    takesEffectSuffix:
      " — new conversations pick it up right away, running ones after their next compaction",
    listTitle: "Agents",
    searchPlaceholder: "Search agents: id / name / description",
    searchEmpty: "No agent matches that.",
    groupByLabel: "Group agents by",
    groupBy: { author: "Group by author", none: "No grouping" },
    authorGroups: {
      user: "Created by users",
      agent: "Created by agents",
      company: "Created in company mode",
    },
    agentCount: (n: number): string => (n === 1 ? "1 agent" : `${n} agents`),
    authorLabel: "Author",
    authors: { user: "User", agent: "Agent", company: "Company mode" },
    authorInfo:
      "How this agent came to be: created by a user, created by an agent in a conversation, or created in company mode. The Agents list can be grouped by it.",
    create: "Create agent",
    createTitle: "Create agent",
    id: "Agent id",
    idHint:
      "2–64 chars: starts with a lowercase letter; lowercase letters, digits and underscores only; cannot be changed later",
    /** The id field's generation clause: the create dialog's name field is labelled Name, not display name. */
    idGenerateHint: "; you can also generate one from the name",
    nameHint: "Leave empty to use the agent id as the name",
    description: "Description",
    createPlugins: "Plugins",
    createPluginsPlaceholder: "No plugins selected",
    createPluginsPicked: (n: number): string => `${n} plugin${n === 1 ? "" : "s"} selected`,
    createPluginsHint:
      "Installed on the agent when it is created (skills, hook packages, MCP servers and workbenches); add or remove them later under Plugins in its settings.",
    createPluginsEmpty: "The plugin library has nothing to install.",
    createLocation: "Location",
    createLocationHere: "This server",
    createLocationInfo:
      "Which server the new agent is created on. An agent created on a machine belongs to that machine: its plugins come from that machine's library, and its settings, chats and deletion all happen there.",
    createStdioQuestion: (agent: string): string => `Create ${agent}?`,
    /** The directory-skills picker's trigger (the field's own label is createDirSkills). */
    createSkillsPlaceholder: "No skills selected",
    createSkillsPicked: (n: number): string => `${n} skill${n === 1 ? "" : "s"} selected`,
    createDirSkills: "Import Skills from a project directory",
    createDirSkillsPick: "No directory selected",
    createDirSkillsHint:
      "Pick a project directory to read the Skills under its .agents/skills and .claude/skills",
    createDirSkillsEmpty: "This directory carries no installable Skills",
    createDirSkillsFound: (n: number): string =>
      `${n} skill${n === 1 ? "" : "s"} found in this directory`,
    createDirSkillsClear: "Don't import from a directory",
    createFromFileHint: "Creating an agent from an exported file?",
    aiCreateTitle: "Create an agent with AI",
    aiCreateIntro:
      "Describe what the agent does, for whom, and what it produces; the agent doing the work uses the agent-initialization skill to create it in the current Project.",
    aiCreatePlaceholder: "e.g. Create an agent that turns my meeting recordings into to-do lists…",
    aiExamples: [
      {
        key: "jotting",
        label: "Jotting agent",
        description: "Fragments of thought filed into a Markdown file system",
        prompt:
          "Create a jotting agent: I will keep sending it fragments of thoughts and half-sentences, and it organizes them into a Markdown file system in the Workspace (one file per topic, an index file it maintains, duplicates merged, a timeline kept), replying after each message with where it filed the content.",
      },
      {
        key: "finance",
        label: "Financial Copilot",
        description: "Fundamentals and valuation from filings, quotes and news",
        prompt:
          "Create a financial Copilot agent: it reads the filings, market data and news links I give it, does fundamental and valuation analysis, presents conclusions as tables and bullet points, flags uncertainty and cites data sources, and never gives direct buy or sell advice.",
      },
      {
        key: "rag",
        label: "Document RAG agent",
        description: "Indexes docs/ first, then answers with citations",
        prompt:
          "Create a document Q&A agent: I will put material into the Workspace's docs/ directory; it first builds an index (a summary per file and section), cites the specific file and passage in every answer, and says plainly that it does not know when the material gives no basis for an answer.",
      },
      {
        key: "research",
        label: "Deep research report agent",
        description: "Outline, multi-round search, cross-checked, a cited report",
        prompt:
          "Create a deep research report agent: given a topic, it first drafts a research outline, then searches and reads sources over several rounds and cross-checks the facts, and finally writes a Markdown report in the Workspace with a table of contents, citations and appendices.",
      },
      {
        key: "report-writer",
        label: "Report-writing agent",
        description: "Structured reports from loose material; id report-writer",
        prompt:
          "Create a report-writing agent with the agent id report-writer: it turns loose material into structured business or technical reports (summary, background, analysis, conclusions and recommendations), produces Markdown files, and attaches a writing checklist.",
      },
    ],
    aiCreateTail: [
      "Use the agent-initialization skill to create a new agent in the current Project from the description above:",
      "- Use the agent id given above if there is one; otherwise pick a short semantic id (starting with a lowercase letter; letters, digits, underscores or hyphens). If the target directory already exists, stop and tell me instead of overwriting it.",
      "- Start from default_agent's system_config.yaml, set its name, description and version, set author to agent (an agent created it), and write the role and rules into its agent_state/AGENTS.md.",
      "- Copy only the skills it really needs from the plugin library (the skill directories default_agent carries); do not over-equip it.",
      "- Do not touch any other agent; run the skill's validation when done.",
      "Finish by telling me the new agent's id, the skills you installed, and how to start a conversation with it (the New chat button on its card on the Agents page).",
    ].join("\n"),
    firstAgentTitle: "No agent of your own yet",
    firstAgentDesc: "Describe the agent you want and let AI create it — or set one up manually.",
    installFromGist: "Install an Agent",
    installTitle: "Install an Agent",
    installDesc:
      "Paste a source; it is read and checked first, then choose the new Agent's id and install. What installs is the definition, with no state.",
    installGist: "Source",
    installSourceHint:
      "Accepted: a gist link or id; npm:<name>[@version]; a GitHub repository link (default branch, or /tree/<branch>); a GitHub release link; a git URL (git+…, git@…, ending in .git); an http(s) link to a tar.gz. A repository that is an Agent directory (agent_state/, workflows/) needs no manifest.",
    installKind: "Source kind",
    installKindAuto: "Detect",
    installKindGithub: "GitHub repository",
    installKindRelease: "GitHub release",
    installKindUrl: "tar.gz link",
    installRead: "Read",
    installReading: "Reading…",
    installChangeGist: "Use another source",
    install: "Install",
    installing: "Installing…",
    installed: (agentId: string) => `Installed Agent ${agentId}`,
    packageSummary: (files: number, size: string) => `${files} files · ${size}`,
    packagedBy: (version: string) => `packaged by PenguinHarness ${version}`,
    packageExcludes:
      "Not included: memory, workspaces, a workflow's state.json, version history, the vault.",
    publishToGist: "Publish to gist",
    publishTitle: "Publish to a GitHub gist",
    publishDesc:
      "Publishes this Agent's definition as a set of readable text files; anyone (or another machine) can install a clean copy of the same Agent from it.",
    publishNoToken:
      "The server has no GitHub identity yet: log in with `gh auth login` (scope `gist`) on the server, or have an admin store a token under Settings → Sharing.",
    publishGistId: "Publish to a different gist",
    publishGistIdPlaceholder: "Leave empty",
    publishGistIdHint:
      "Empty: updates this Agent's own gist when something changed, and spends no request when nothing did; an Agent that was never published gets a new gist. A link or id publishes to that gist instead, and always writes — use it when the gist was deleted or edited on GitHub.",
    publishPublic: "Public gist",
    publishViaGh: "Publishes as the `gh` CLI logged in on the server.",
    publishViaToken: "Publishes with the GitHub token stored on the server.",
    publishUpdates: "Updates:",
    publishUnchanged: "The gist already held exactly this: nothing was written.",
    publish: "Publish",
    publishUpdate: "Update gist",
    publishing: "Publishing…",
    published: (files: number, size: string) => `Published ${files} files (${size}).`,
    sessionCount: (n: number): string => `${n} session${n === 1 ? "" : "s"}`,
    toolCount: (n: number): string => `${n} tool${n === 1 ? "" : "s"}`,
    vaultKeyCount: (n: number): string => `${n} vault key${n === 1 ? "" : "s"}`,
    scheduleCount: (n: number): string => `${n} scheduled task${n === 1 ? "" : "s"}`,
    memoryCount: (n: number): string => (n === 1 ? "1 memory" : `${n} memories`),
    updatedAt: "Last modified",
    activity: (days: number): string => `${days}-day session activity`,
    settings: "Agent settings",
    backToList: "Back to Agents",
    tabOverview: "Overview",
    tabPrompt: "System Prompt",
    tabMemory: "Memory",
    tabRuntime: "Runtime",
    tabTools: "Tools",
    tabPlugins: "Plugins",
    tabVault: "Vault",
    tabSchedules: "Schedules",
    tabApi: "API",
    stateDir: "State path",
    copyStateDir: "Copy State path",
    agentsMd: "AGENTS.md",
    systemPrompt: "System prompt",
    placeholdersTitle: "Available placeholders (click to insert)",
    insertPlaceholder: "Insert at the system prompt cursor",
    /** Order must match the default system prompt (core default-config.ts DEFAULT_SYSTEM_PROMPT). Inner tokens ({{VAULT_KEYS}} etc.) live in each feature tab's promptPlaceholders instead. */
    placeholders: [
      ["{{AGENTS_MD}}", "Injects the AGENTS.md content"],
      [
        "{{VAULT}}",
        "Injects the vault block (vault.prompt with the key-name list); empty when its toggle is off",
      ],
      [
        "{{SKILLS}}",
        "Injects the skills block (skills.prompt with installed-skill metadata); empty when its toggle is off",
      ],
      [
        "{{MEMORY}}",
        "Injects the memory block: memory.prompt plus memory.workspace_prompt (persistent workspaces only); empty when memory is off",
      ],
      [
        "{{SCHEDULES}}",
        "Injects the scheduled-tasks block (schedules.prompt with the task-name roster); empty when its toggle is off",
      ],
      ["{{PLATFORM}}", "Runtime platform"],
      ["{{OS_VERSION}}", "Operating system version"],
      ["{{SHELL}}", "Shell used to run commands"],
      ["{{DATE}}", "Current date"],
      [
        "{{PROJECT_DIR}}",
        "PenguinHarness app data root — all agents' data and project-level data; not the task working directory",
      ],
      ["{{AGENT_ID}}", "Current agent id"],
      ["{{CWD}}", "Absolute Workspace path"],
      ["{{PROVIDER}}", "Model provider group"],
      ["{{MODEL_ID}}", "Upstream model id"],
      ["{{SESSION_ID}}", "Current Session id"],
    ] as ReadonlyArray<readonly [string, string]>,
    maxTurns: "Maximum turns per task",
    maxTurnsHint: "-1 means unlimited",
    maxTokens: "Maximum output tokens",
    timeoutMs: "Model response timeout (ms)",
    timeoutMsHint: "Idle budget between upstream events, ms — not a cap on the whole request",
    compaction: "Context compaction",
    maxContextLength: "Context token threshold",
    maxContextLengthHint: "Context threshold that triggers compaction",
    maxSessionTurns: "Session turn threshold",
    maxSessionTurnsHint: "Turn threshold that triggers compaction",
    compactionMode: "Compaction method",
    compactionModeNames: { summarize: "Summarize", discard: "Discard context" } as Readonly<
      Record<string, string>
    >,
    compactionModeOptions: [
      [
        "summarize",
        "Summarizes the old context with the model, then continues from that summary in a fresh window (default).",
      ],
      [
        "discard",
        "Drops the old context without summarizing; the next turn starts fresh in a new window.",
      ],
    ] as ReadonlyArray<readonly [string, string]>,
    compactionPrompt: "Summary prompt",
    maxRounds: "Max tool rounds",
    maxRoundsInfo:
      "How many tool rounds (writing hand-off files, for example) a summarize compaction may take before its summary. Once they are used up without one, the next context opens with the hand-off note.",
    maxRoundsHint: "0 allows none",
    maxRoundsInvalid: "Must be an integer of 0 or more",
    compactionReminder: "Per-round reminder",
    compactionReminderInfo:
      "The line sent to the model after the tool outputs of each tool round while it writes the summary.",
    compactionReminderHint:
      "Placeholders: {{ROUNDS_USED}}, {{ROUNDS_LEFT}}, {{SCRATCHPAD_DIR}}. Leave blank to send none",
    compactionHandoffNote: "Hand-off note",
    compactionHandoffNoteInfo:
      "When no summary could be had, the next context opens with this note: the harness fills its placeholders from the Trace file, without asking the model.",
    compactionHandoffNoteHint:
      "Placeholders: {{ERROR}}, {{USER_MESSAGES}}, {{LAST_TURN}}, {{TRACE_PATH}}, {{SCRATCHPAD_DIR}}. Leave blank for the quoted data alone",
    numberInvalid: "Must be a positive integer or -1",
    numberCannotClear: "A saved value can't be cleared: enter a number, or use Reset to restore it",
    toolFieldInvalid: (name: string, field: string) =>
      `${name}: ${field} must be a positive integer or -1`,
    deleteTool: "Delete tool",
    deleteToolNamed: (name: string): string => `Delete tool ${name}`,
    deleteToolBody: (name: string): string =>
      `After deleting ${name}, this Agent can no longer use it. New conversations apply the change immediately; existing conversations apply it when their context is next rebuilt. Other unsaved settings are not submitted.`,
    toolPermission: "Access permissions",
    permissionReadLabel: "Read-only",
    permissionReadDescription: "Only reads. Auto-approved when the approval mode is read-only.",
    permissionReadWriteLabel: "Read and write",
    permissionReadWriteDescription:
      "Can modify things. Needs manual confirmation when the approval mode is read-only.",
    toolTimeout: "Execution timeout (ms)",
    toolMaxOutput: "Maximum output characters",
    toolCallDescription: "Call description",
    callDescriptionHint:
      "When enabled, the model writes a short description for each tool call, shown while it runs. Turning this off stops requesting that description. Available only for tools that accept a description.",
    mcpServers: "MCP Servers",
    mcpDesc:
      "Connect external MCP Servers: their tools join this agent's toolset as mcp__<name>__<tool>. Changes in this block save immediately.",
    mcpEmpty: "No MCP Servers configured yet",
    mcpAdd: "Add MCP Server",
    mcpEditTitle: "Edit MCP Server",
    mcpRemove: "Remove",
    mcpName: "Name",
    mcpNameHint: "Tool-name prefix: mcp__<name>__<tool>; letters, digits, _ and - only",
    mcpTransport: "Connection type",
    mcpTransportStdio: "Local process: spawns command and talks over stdin/stdout",
    mcpTransportHttp: "Streamable HTTP: the current spec's remote transport",
    mcpTransportSse: "Legacy HTTP+SSE: kept for servers that have not migrated",
    mcpTarget: "Command / URL",
    mcpCommand: "Command",
    mcpArgs: "Arguments",
    mcpArgsHint: "One argument per line",
    mcpEnv: "Environment variables",
    mcpEnvHint:
      "One KEY=value per line; a ${KEY} in a value is read from the agent's vault when the server connects, and nothing else from the vault reaches the process",
    mcpCwd: "Working directory",
    mcpCwdHint: "Leave empty to use the Session's Workspace",
    mcpUrl: "Server URL",
    mcpHeaders: "Request headers",
    mcpHeadersHint:
      "One Header-Name: value per line (auth headers such as Authorization); a ${KEY} in a value is read from the agent's vault when the server connects",
    mcpPermission: "Access permissions",
    mcpPermissionAuto: "Automatic",
    mcpPermissionAutoLabel: "Automatic",
    mcpPermissionAutoDescription:
      "Each tool gets the level its own readOnlyHint annotation implies: read-only when it declares one, read & write otherwise.",
    mcpPermissionReadDescription:
      "Treat every tool of this server as read-only, whatever it declares. Auto-approved when the approval mode is read-only.",
    mcpPermissionReadWriteDescription:
      "Treat every tool of this server as read & write, whatever it declares. Needs manual confirmation when the approval mode is read-only.",
    mcpPermissionHint:
      "Only the read-only approval mode reads this level; allow-all, deny-all and always-ask ignore it. It never restricts what the server itself can do — marking a server read-only that is not one only drops the confirmation read-only mode would have asked for.",
    mcpConnectTimeout: "Connection timeout (ms)",
    mcpBudgetsHint:
      "Leave empty for defaults: connectTimeoutMs is the connect + tool-discovery budget (default 10000); timeoutMs / maxOutputLength bound every tool of this Server.",
    mcpNameInvalid: "Letters, digits, _ and - only, starting with a letter or digit",
    mcpUrlInvalid: "Must be a valid http(s) URL",
    mcpLineInvalid: (line: number): string => `Line ${line} is not valid`,
    mcpNumberInvalid: "Must be an integer > 0",
    mcpDuplicateName: "A server with this name already exists",
    mcpTest: "Test connection",
    mcpTestAll: "Test all",
    mcpTestSaveFirst:
      "Save it first, then test: an entry that uses values from the vault is tested only as saved.",
    mcpTestSaveFirstBadge: "Save first",
    mcpTesting: "Testing…",
    mcpTestOk: (toolCount: number, latencyMs?: number): string => {
      const timing = latencyMs !== undefined ? ` (${(latencyMs / 1000).toFixed(1)}s)` : "";
      return toolCount === 0
        ? `Connected, but the server exposes no tools${timing}`
        : `Connected — ${toolCount} tool${toolCount === 1 ? "" : "s"}${timing}`;
    },
    mcpTestFail: (detail: string): string => `Connection failed: ${detail}`,
    mcpTestAllConfirm: (n: number): string =>
      `Connects to ${n === 1 ? "the configured MCP server" : `each of the ${n} configured MCP servers`} in turn and runs tool discovery (real connections, nothing is saved); results land on each row.`,
    mcpTestAllStart: "Start test",
    mcpTestPending: "Testing…",
    mcpTestBadge: (toolCount: number, latencyMs?: number): string =>
      `${toolCount} tool${toolCount === 1 ? "" : "s"}${latencyMs !== undefined ? ` · ${(latencyMs / 1000).toFixed(1)}s` : ""}`,
    mcpTestBadgeFail: "Connection failed",
    mcpDeleteTitle: "Delete MCP Server",
    mcpDeleteConfirm: (name: string): string =>
      `Delete MCP Server "${name}"? Its tools stop being available from the next Session on.`,
    mcpInstalledBy: (plugin: string): string => `Installed by plugin ${plugin}`,
    mcpFromPlugin: (plugin: string): string =>
      `From plugin ${plugin}: reinstalling the plugin replaces this entry.`,
    mcpRemoveFromPlugin: (plugin: string): string =>
      `The ${plugin} plugin installed it; reinstall it under Plugins in this agent's settings.`,
    defaultValue: "(default)",
    onMachineHint: (machine: string) =>
      `This agent lives on ${machine}: its settings, chats and deletion all happen on that machine, apart from this server's agents of the same id.`,
    usageThisServerOnly: "The usage center counts this server's agents only",
    readingMachineAgents: (machine: string): string => `Reading the agents on ${machine}…`,
    deleteConfirmOnMachine: (name: string, machine: string): string =>
      `Delete agent "${name}" on ${machine}? Its directory there (including all Traces) will be removed recursively and cannot be recovered.`,
    deleteAgent: "Delete agent",
    builtinUndeletable: "Built-in agents cannot be deleted",
    employeesSection: "Company employees",
    employeesSectionInfo:
      "These agents are employees of an organization and work in company mode. You can still chat with them and change their settings here; one can be deleted only after it leaves its organization in company mode.",
    employmentLine: (orgName: string, title: string): string => `${orgName} · ${title}`,
    employedUndeletable: (employments: ReadonlyArray<{ orgName: string; title: string }>): string =>
      `This agent is an employee of ${employments.map((e) => `organization "${e.orgName}" (${e.title})`).join(", ")}; make it leave ${employments.length > 1 ? "those organizations" : "the organization"} in company mode first`,
    employeeMark: (employments: ReadonlyArray<{ orgName: string; title: string }>): string =>
      `Company employee: ${employments.map((e) => `${e.orgName} · ${e.title}`).join(", ")}`,
    deleteConfirm: (name: string): string =>
      `Delete agent "${name}"? Its directory (including all Traces) will be removed recursively and cannot be recovered.`,
    deletingAgent: (name: string): string => `Deleting agent "${name}"`,
    deletedAgent: (name: string): string => `Deleted agent "${name}"`,
    deleteIncomplete: (name: string): string =>
      `Some files of agent "${name}" could not be removed`,
    deleteCounting: (found: number): string =>
      `Counting: ${found.toLocaleString("en-US")} ${found === 1 ? "item" : "items"} found`,
    deleteRemoving: (removed: number, total: number): string =>
      `${removed.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${total === 1 ? "item" : "items"} removed`,
    deleteRemoved: (total: number): string =>
      `${total.toLocaleString("en-US")} ${total === 1 ? "item" : "items"} removed`,
    deleteRetryOnRestart: (error: string): string =>
      `${error}. The rest is removed when the server next starts.`,
    stateTitle: "Agent State",
    stateVersion: "Agent State version",
    transferDesc:
      "Export… packs the agent into a zip. Replace from file… replaces its Agent State from an exported file; its conversations, vault and API keys stay, and a backup snapshot is written first.",
    exportOpen: "Export…",
    replaceOpen: "Replace from file…",
    exportAgent: "Export agent",
    importAgent: "Import agent",
    exportTitle: (name: string): string => `Export agent: ${name}`,
    exportInclude: "Include",
    exportSkills: "Skills",
    exportHooks: "Hooks",
    exportWorkbenches: "Workbenches",
    exportWorkbenchData: "With their data",
    exportSchedulesHint: "They run on their schedule once imported",
    exportTraces: "Conversations",
    exportTracesNone: "None",
    exportTracesLast: "Latest N",
    exportTracesRange: "Date range",
    exportTracesCount: "Number of conversations",
    exportVaultNote:
      "The vault never goes into the zip; a value written into the config itself travels as it is.",
    exportAction: "Export",
    exporting: "Exporting…",
    replaceTitle: (name: string): string => `Replace from file: ${name}`,
    migrateTitle: "Migrate from another framework",
    migrateInfo:
      "The Project's default agent reads the source in a new conversation with the agent-porting skill, creates the new agent, and says what it could not move. The prompt only lands in the message box; sending it is up to you.",
    migrateFramework: "Source framework",
    migrateOther: "Other",
    migratePath: "Path",
    migratePathOther: "Path or description",
    migratePrompt: (framework: string | null, source: string, projectId: string): string =>
      [
        framework === null
          ? `Migrate this source into a new PenguinHarness agent: ${source}`
          : `Migrate the ${framework} setup into a new PenguinHarness agent. Source: ${source}`,
        "Use the agent-porting skill:",
        "- Read the source in full: instruction files, skills, commands, MCP servers, hooks, subagents and memory. Read only; change nothing in the source.",
        "- Never copy the value of a key, token or password; note only the names that need filling in.",
        "- Write the new agent in a scratch folder, in the agent zip layout the skill describes.",
        `- Import it with \`penguin agent import <that folder> --project-id ${projectId}\`; if the id is taken, pick another with --agent-id.`,
        "- Finally tell me the new agent's id, what was mapped, what was not and why, and the vault keys to fill in.",
      ].join("\n"),
    importFileTitle: "Import a file",
    importFileHint: ".zip, or an older .tar.gz package until 1.0",
    importPick: "Choose a file",
    importAction: "Import",
    importing: "Importing…",
    importExists: (id: string): string => `The id ${id} is taken`,
    importRename: "Use another id",
    importOverwrite: "Overwrite the existing agent",
    replaceAction: "Replace",
    overwriteTitle: "Replace the Agent State",
    overwriteBody: (agentId: string, file: string): string =>
      `Replace the Agent State of ${agentId} from ${file}? Parts the file does not carry, its conversations, vault and API keys stay. A backup snapshot is written first.`,
    importDone: (name: string, overwritten: boolean, imported: number, skipped: number): string =>
      `${overwritten ? "Overwrote" : "Imported"} the agent ${name}; conversations: ${imported} imported, ${skipped} already here and skipped`,
    resetConfigTitle: "Restore default configuration",
    resetConfigAction: "Restore default configuration",
    resetConfigConfirmBody:
      "This overwrites the agent's existing configuration with the current defaults: the custom system prompt, tool list, model/compaction settings and MCP servers are all replaced, keeping only name, description and author. Like a skill update this cannot be undone. Continue?",
    resetConfigDone: "Configuration restored to the current defaults",
    kernelTitle: "Kernel",
    kernelLegacy: "predates kernel versioning",
    kernelOutdatedHint: "Kernel update available",
    kernelUpdateNeeded: "Kernel update needed",
    kernelUpToDate: "Up to date",
    kernelUpdateTitle: "Update kernel",
    kernelCurrent: "current",
    kernelLatest: "latest",
    kernelUpdateAction: "Update kernel",
    kernelUpdateConfirmBody:
      "Settings tabs you have not customized will be updated to the current built-in defaults; a tab you have edited stays unchanged in full and is listed in the result. Name, description, author, the State version and MCP servers are unaffected. Continue?",
    kernelUpdateDone: (version: string, advanced: number): string =>
      advanced > 0
        ? `Kernel updated to ${version}; ${advanced} tab(s) now follow the new defaults`
        : `Kernel updated to ${version}; every tab was already current or kept as customized`,
    kernelUpdateKeptIntro: "Kept whole because customized:",
    kernelListSeparator: ", ",
    apiEnable: "Enable API access",
    apiEnableHint:
      "External programs can talk to this agent with the URL, a key and the Agent ID; the conversations are archived, listed in Settings › Archived chats.",
    apiOwnerOnly: "Only the Project owner can change these settings.",
    apiAdminOff:
      "An admin has turned the Agent API off for this server: every API request is refused, and the settings and keys here are kept.",
    apiRunLimits: "Run settings",
    apiConcurrency: "Maximum concurrent runs",
    apiConcurrencyHint:
      "The maximum number of running sessions for this Agent. New API runs receive HTTP 429 at the limit. Saving applies immediately without interrupting running sessions.",
    apiConcurrencyInvalid: "Enter a whole number greater than 0.",
    apiReadDocs: "Read the documentation",
    apiCopyAgentPrompt: "Copy prompt for Agent",
    apiAgentPrompt: (docsUrl: string, baseUrl: string, agentRef: string) =>
      `Read the PenguinHarness Agent API guide at ${docsUrl}, then help me write code to call this Agent.\n\nBase URL: ${baseUrl}\nAgent ID: ${agentRef}\n\nUse the @prismshadow/amsp SDK: stream() for the streamed records and await run() for the complete result. When a key is required, read PENGUIN_AGENT_KEY from the environment; do not hardcode it. Continue existing conversations with sessionId. Follow the guide for approval requests and HTTP 429, respecting Retry-After on 429 responses.`,
    apiSessionSettings: "New session settings",
    apiSessionSettingsHint:
      "Applies to new API sessions. An unset model follows the Project default; an unset thinking level follows the Agent configuration; an unset workspace creates a temporary workspace.",
    apiApprovalMode: "Approval mode",
    apiApprovalModeHint:
      "Applies to API conversations created from now on; when a mode asks, the request goes to the caller and can also be answered here.",
    apiConnection: "Connection",
    apiBaseUrl: "Base URL",
    apiBaseUrlOnMachine: (machine: string): string => `Base URL (on ${machine})`,
    apiAgentId: "Agent ID",
    apiCopy: (what: string): string => `Copy ${what}`,
    apiKeys: "Keys",
    apiKeysEmpty: "No keys yet.",
    apiNewKey: "New key",
    apiKeyName: "Key name",
    apiKeyCreated: "Created",
    apiKeyLastUsed: "Last used",
    apiKeyNever: "never",
    apiKeyShownOnce: "This key is shown once; copy it now.",
    apiCopySecret: "Copy key",
    apiKeyDone: "Done",
    apiDeleteKey: "Delete key",
    apiDeleteKeyBody: (name: string): string =>
      `Delete the key "${name}"? Programs using it are refused at once; this cannot be undone.`,
    apiOpen: "Allow keyless access",
    apiOpenHint:
      "Anything that can reach this address can talk to the agent; recommended for loopback use only.",
    apiExamples: "Examples",
    apiOpenTitle: "Allow keyless access?",
    apiOpenBody:
      "Once on, anything that can reach this server's address can talk to this agent without a key, on the Project's models and credentials, with tools run under the API conversations' approval mode. Turn it on only for a server that listens on loopback.",
    apiOpenConfirm: "Allow anyway",
    apiOffTitle: "Turn API access off?",
    apiOffBody:
      "External programs can no longer talk to this agent. The approval mode and the keys are kept and work again once it is back on.",
    apiOff: "Turn off",
    apiOn: "API access on",
    apiTry: "Try it",
    apiTryHint:
      "Runs the route a program calls, your sign-in in place of a key, and shows what it receives; the conversation is archived, listed in Archived chats.",
    apiTryExample: "What time is it now?",
    apiTryRun: "Run",
    apiTryStop: "Stop",
    apiTryFollowUp: "Continue this conversation…",
    apiTryNewSession: "New conversation",
    apiTryRendered: "Rendered",
    apiTryRaw: "Raw",
    apiTryCopyRaw: "Copy the raw lines",
    apiTryEmpty: "The stream shows here once you run.",
    apiTryStatus: "Status",
    apiTryRequests: "Requests",
    apiTryTokens: "Tokens (output / total)",
    apiTryCacheRead: "Cache read",
    apiTryCacheWrite: "Cache write",
    apiTryElapsed: "Elapsed",
    apiTryStreamBroken: "The stream ended before data: [DONE].",
    apiTryUnfinished: "The run did not reach its end: its last task_begin was never closed.",
  },

  models: {
    title: "Models",
    addCustom: "Add custom model",
    addToGroup: "Add model",
    editTitle: "Model settings",
    addTitle: "Add model",
    addProtocolHintPinned: (protocol: string): string =>
      `Models in this group always use the ${protocol} protocol; set the base URL to your own server`,
    addProtocolHintInherit: (protocol: string): string =>
      `Models in this group use the ${protocol} protocol; leave the base URL, API key and protocol empty to follow the group`,
    autoRouteNone:
      "A vendor group routes a model by the vendor prefix its ID begins with (gpt-, claude-, gemini-, glm-, kimi-, deepseek-, minimax-), and this model ID cannot be routed. If it uses an OpenAI-compatible endpoint, move it to Custom.",
    useCustomGroup: "Move to Custom",
    /** Warning on a hand-added vendor-group row whose model id MMSP cannot route — it begins with no known vendor prefix (such a row can no longer be created, only inherited). */
    vendorRowUnroutable:
      "This model ID cannot be routed and will fail at request time: a vendor group only routes IDs that begin with a known vendor prefix.",
    /** The way out offered beside that warning: opens the config dialog with the row already in the custom group. */
    moveToCustomGroup: "Move to a custom group",
    /** Connectivity test on a hand-added row: replaces MMSP's "No client for model" sentence, which names client types the user has no way to act on. */
    testNotRoutable:
      "Failed: this model ID cannot be routed. A vendor group only routes IDs that begin with a known vendor prefix — move it to a custom group and pick or detect its protocol.",
    addGroup: "Add group",
    addGroupTitle: "Add group",
    addGroupDesc:
      'User-defined groups share Custom semantics. "Import models" detects (or lets you pick) the endpoint\'s protocol, fetches the models it serves and imports the ones you tick — the base URL, API key and protocol you enter are saved once as the group\'s settings, and every imported model follows them; "Create only" adds models one by one after the group. Groups live on model entries — the group appears once its first model is saved.',
    groupModeCreate: "Create only",
    groupModeImport: "Import models",
    groupImportFetch: "Fetch model list",
    groupImportPicked: (n: number): string => (n === 1 ? "Import 1 model" : `Import ${n} models`),
    groupImportPickTitle: "Models to import",
    groupImportPickCount: (picked: number, total: number): string =>
      `${picked} of ${total} selected`,
    groupImportSelectAll: "Select all",
    groupImportSelectNone: "Select none",
    groupImportFilter: "Filter by model id",
    groupImportNeedUrl: "Fill in a valid base URL first (http/https)",
    groupImportKeyHint: "The endpoint's API key (required unless the URL is the vendor's own)",
    groupImportListing: "Fetching model list…",
    groupImportSaving: (n: number): string =>
      n === 1 ? "Importing 1 model…" : `Importing ${n} models…`,
    groupImportUnsupported: "This protocol cannot list models — add them manually",
    groupImportFailed: "Fetching the model list failed",
    groupImportEmpty: "No models to import from this endpoint",
    groupImported: (added: number, skipped: number): string => {
      const models = added === 1 ? "1 model" : `${added} models`;
      if (skipped === 0) return `Imported ${models}`;
      return `Imported ${models}, skipped ${skipped === 1 ? "1 entry" : `${skipped} entries`}`;
    },
    groupNameLabel: "Group name",
    groupNameHint: "Starts with a lowercase letter / digit; may contain - and _",
    groupNameInvalid:
      "Group names may only use lowercase letters, digits, - and _ (starting with a letter or digit), up to 32 characters",
    groupNameExists: "This name is taken by a built-in group or an existing entry",
    groupEmptyHint: "No models in this group yet; use “Add model” to create one",
    deleteGroup: "Delete group",
    deleteGroupTitle: "Delete group",
    deleteGroupConfirm: (label: string, n: number): string =>
      `Delete the group “${label}”? ${n === 1 ? "Its 1 model and its" : `Its ${n} models and their`} API key configuration will be removed.`,
    groupDeleted: (n: number): string => `Group deleted (${n === 1 ? "1 model" : `${n} models`})`,
    searchPlaceholder: "Search models: id / name / provider",
    noSearchResults: "No matching models",
    syncNewPresets: "Add new models",
    syncNewPresetsHint:
      "Adds only the built-in presets this Project lacks; the models already here, the models you added yourself, group settings and API keys are left as they are",
    presetsAdded: (n: number): string =>
      n === 1 ? "Added 1 preset model" : `Added ${n} preset models`,
    presetsNone: "No new preset models",
    restoreDefaults: "Restore defaults",
    restoreDefaultsTitle: "Restore default model settings",
    restoreDefaultsBody:
      "Only API keys are kept. Every other model setting returns to the built-in defaults, and the models and groups you added are deleted. This cannot be undone.",
    restoredDefaults: "Model settings restored to defaults",
    aiAddTitle: "Add a model group with AI",
    aiAddIntro:
      "Hand the agent a model listing page or a description of the service, and it adds the models as one group with penguin config commands. For an OpenAI-compatible endpoint that lists its own models, Add group → Import models is faster.",
    aiAddPlaceholder:
      "Paste the URL of a model listing page, or describe the service to connect (gateway URL, authentication, model ids)…",
    aiAddExamples: [
      {
        key: "openrouter",
        label: "OpenRouter's popular models",
        description: "Reads the listing page, adds a group of your own",
        prompt:
          "Add the popular models on https://openrouter.ai/models as a group of my own (ask me for the API key first).",
      },
      {
        key: "vllm",
        label: "A self-hosted vLLM server",
        description: "OpenAI-compatible endpoint plus a model id",
        prompt:
          "Connect my self-hosted vLLM server at http://10.0.0.5:8000/v1, model id qwen3-32b, as a vllm group.",
      },
      {
        key: "ollama",
        label: "Local Ollama",
        description: "Adds the models already pulled locally",
        prompt:
          "Add the models already available on my local Ollama (http://localhost:11434) as an ollama group.",
      },
      {
        key: "deepseek",
        label: "DeepSeek's official model",
        description: "Into the deepseek group, set as the default",
        prompt:
          "Add DeepSeek's official deepseek-v4-pro to the deepseek group and make it the default model.",
      },
    ],
    aiAddTail: (projectId: string): string =>
      [
        "Use the penguin-config skill for the configuration above:",
        "- Every command below carries `--root <data root>`, the parent directory of the App Data Dir in your Environment section. Your command environment does not name that root, so a command without `--root` configures a different one and nothing reaches this Project.",
        `- Run \`penguin config model add --provider <group> --model-id <upstream id> --project-id ${projectId} --root <data root> [--base-url <endpoint>] [--client-type openai] [--api-key <key>] [--context-window <n>] [--price-cache-read <n> --price-cache-write <n> --price-output <n>]\` once per model: \`--provider\` is mandatory, \`--model-id\` takes the gateway's own model id, and an OpenAI-compatible endpoint gets \`--client-type openai --base-url <endpoint>\`.`,
        "- When the source is a web page, fetch it first: add the models I named, or the most popular ones when I named none, about 10 at most.",
        "- When an API key is needed and I did not give one, ask me once; if I do not provide it, leave the key empty and tell me to fill it in on the Models page.",
        "- Never read or edit .project_config.toml; configuration goes through penguin commands only.",
        `- Finish with \`penguin config model list --project-id ${projectId} --root <data root>\` and show me the result.`,
      ].join("\n"),
    platformSyncResult: (added: number, updated: number): string => {
      const models = (n: number): string => (n === 1 ? "1 model" : `${n} models`);
      if (added === 0) return `Updated ${models(updated)}`;
      if (updated === 0) return `Added ${models(added)}`;
      return `Added ${models(added)}, updated ${models(updated)}`;
    },
    platformUpToDate: "Already up to date",
    homepage: "Model page",
    speedTest: "Speed test",
    /** The same icon button while its group's run is going: stops after the probe in flight. */
    speedTestStop: "Stop speed test",
    speedTestTitle: "Speed test",
    speedTestConfirm: (n: number): string =>
      `This sends one real request to ${n === 1 ? "the model in this group" : `each of the ${n} models in this group, one at a time,`} to measure time-to-first-token (TTFT) and output rate (TPS). It consumes a small amount of API quota. Continue?`,
    speedTestStart: "Start",
    speedPending: "Testing…",
    speedFailed: "Test failed",
    ttftTitle: "Time to first token (TTFT)",
    tpsTitle: "Output rate (TPS)",
    modelCount: (n: number): string => `${n} model${n === 1 ? "" : "s"}`,
    modelId: "Model ID",
    modelIdHint: "The upstream API model id, e.g. gpt-5.5",
    displayName: "Display name",
    displayNameHint: "Defaults to the model ID",
    providerGroup: "Group",
    contextWindow: "Context window",
    tokenUnit: "Token",
    contextWindowHint: "Leave empty if unknown",
    maxTokens: "Max output tokens",
    maxTokensHint: "Empty = inherit agent setting",
    maxTokensTitle:
      "Caps output tokens per request; leave empty to inherit the agent setting — lower it for small-context models",
    maxTokensInvalid: "Must be a positive integer",
    clientTypeLocked: (t: string): string => `Protocol: ${t} (kept as configured; not editable)`,
    protocol: "Protocol",
    protocolNames: {
      "openai-responses": "OpenAI Responses",
      "ant-messages": "Anthropic Messages",
      "openai-chat": "OpenAI Chat Completions",
      "google-genai": "Google GenAI (generateContent)",
      mmsp: "MMSP",
    } satisfies Record<ProtocolClientType, string> as Record<string, string | undefined>,
    protocolTriggerTitle: (name: string): string => `Protocol: ${name}. Click to change it.`,
    /** Suffix placeholder while no protocol is selected — never a protocol name, so nothing looks pre-chosen. */
    protocolUnset: "Select protocol",
    detectProtocol: "Detect",
    detectProtocolHint: "Probe the base URL and apply the protocol it serves",
    detecting: "Detecting…",
    /** Success toast; the protocol itself then shows in the base URL field's suffix. */
    detectedProtocol: (name: string): string => `Detected ${name}; applied`,
    /** Success toast when the probe answered on a tidied-up base URL, which the field now holds. */
    detectedProtocolAndUrl: (protocol: string, url: string): string =>
      `Detected ${protocol}; base URL normalized to ${url}`,
    /** The ONE failure toast: every mode collapses to it, naming only what the user can act on. */
    detectFailedBody: "Could not detect the protocol. Please check the API key and the base URL.",
    /** The vision probe learned nothing: not a protocol problem, so it must not send the reader to the key or the URL. */
    detectVisionFailed: "Could not tell whether this model accepts images; vision left as it was",
    /** Save-time detection came back empty: the save proceeds on the compatible client. */
    detectFellBack: "Protocol not detected; saved as OpenAI Chat Completions",
    addProtocolHintDetect:
      "Pick the protocol from the base URL field's suffix (OpenAI Responses / Anthropic Messages / OpenAI Chat Completions / Google GenAI / MMSP), or press Detect to probe the endpoint for one of the first three — saving without one detects it first",
    vision: "Vision support",
    /** Detect action beside the vision switch. */
    detectVision: "Detect",
    detectingVision: "Testing…",
    detectVisionHint:
      "Send one tiny test image to see whether this model accepts images (uses your API key)",
    detectVisionNeedsId: "Fill in the model id first, then detect.",
    detectVisionOk: "This model accepts images; vision turned on",
    detectVisionNo: "This model does not accept images; vision left off",
    visionOffProxyHint: "Images are read via the vision proxy model",
    fastMode: "Fast mode",
    fastModeHint:
      "Faster output, billed at the provider's premium tier; the Cost center still counts it at the entry's standard prices",
    fastModeUnsupported:
      "This model does not support fast mode — turn it off, or its requests will fail",
    fastModeConfirmTitle: "Enable fast mode",
    fastModeConfirmBody:
      "Fast mode is billed at the provider's premium price list (MiniMax charges 1.5x standard; OpenAI and Anthropic publish separate premium rates). The entry's recorded per-token prices are not adjusted, so the Cost center will under-report this usage.",
    fastModeConfirmPreview:
      "Anthropic's fast mode is a limited research preview: until your organization is granted access, requests return a 429 rate-limit error.",
    fastModeBadge: "Fast",
    visionBadge: "Vision",
    freeBadge: "Free",
    /**
     * Rides the group's own collapse bar, which on this group carries five actions — the most
     * crowded row on the page. One word, because the vendor name beside it is what a reader
     * needs first and is the element that truncates.
     */
    recommendedGroup: "Recommended",
    pinGroup: "Add to favorites",
    unpinGroup: "Remove from favorites",
    foldedGroups: (n: number): string => (n === 1 ? "1 more group" : `${n} more groups`),
    discountBadge: (pct: number): string => `${pct}% off`,
    discountTitle: (pct: number): string => `Promotion: ${pct}% off the list price`,
    offPeakTitle: (pct: number, peak: PeakWindows): string => {
      const day = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
      const days = peak.everyDay
        ? "every day"
        : peak.days
            .map(([from, to]) =>
              from === to ? day[from - 1] : `${day[from - 1]} to ${day[to - 1]}`,
            )
            .join(", ");
      const clock = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;
      const hours = peak.hours.map(([from, to]) => `${clock(from)}–${clock(to)}`).join(" and ");
      return `Off-peak rate: ${pct}% off list. Peak hours bill at list price — ${hours} Beijing time, ${days}`;
    },
    visionModelBadge: "Proxy vision",
    usedTokens: (v: string) => `${v} toks`,
    usedTokensTitle: "Tokens this model has used, all time",
    setVisionModel: "Set as proxy vision model",
    visionModelHint: "Describes images for models without vision when they read one with read_file",
    priceUnitShort: "/M tok",
    testConnection: "Test connection",
    testing: "Testing…",
    testOk: (ms: number): string => `Connected (${ms} ms)`,
    testFailed: (msg: string): string => `Failed: ${msg}`,
    priceCacheRead: "Cache read price",
    priceCacheWrite: "Cache write price",
    priceOutput: "Output price",
    priceBlankHint: "Empty = not costed",
    promotionPriceHint: (pct: number): string =>
      `These are list prices. A running promotion takes ${pct}% off them; changing a price cancels it`,
    currency: "Currency",
    currencyUsd: "USD $",
    currencyCny: "CNY ¥",
    apiKey: "API key",
    apiKeyKeepHint: "Leave empty to keep the current key",
    apiKeyEnvHint: (envKey: string): string => `Leave empty to use the ${envKey} env var`,
    apiKeyEnterHint: "Enter an API key",
    apiKeyKeylessHint: "Leave blank to use no API key",
    keyConfigured: "Key configured",
    clearApiKey: "Clear stored API key",
    baseUrl: "Custom base URL",
    baseUrlSuffixTitle:
      "The client appends the protocol path shown at the field's right edge to the base URL",
    baseUrlRequired: "A base URL is required",
    baseUrlInvalid: "The base URL must be a full URL starting with http:// or https://",
    contextWindowDefaultHint: (n: number): string => `Defaults to ${n} if empty`,
    confirmDeleteTitle: "Delete model",
    confirmDelete: (name: string): string =>
      `Delete "${name}"? Its configuration and API key will be removed.`,
    getApiKey: "Manage keys",
    getModelIds: "Get model IDs",
    modelList: "Model list",
    groupSettings: "Settings",
    groupMenuTitle: (sort: string): string => `Settings · Sort: ${sort}`,
    sortHeading: "Sort",
    sortModes: {
      "price-asc": "Price (low to high)",
      "price-desc": "Price (high to low)",
      name: "Name (A→Z)",
    },
    groupSettingsEntry: "Group settings…",
    groupSettingsTitle: (label: string): string => `${label} group settings`,
    clearGroupKey: "Clear the group key",
    baseUrlDefault: "Leave blank to use the default base URL",
    baseUrlEnterHint: "Enter a base URL",
    detectNeedsBaseUrl: "Enter a base URL first",
    protocolNone: "Not set",
    protocolRoutedById: "Routed by model ID",
    protocolEachModel: "Each model sets its own",
    protocolFollowGroup: "Follow group",
    protocolFixedHint: (group: string, protocol: string): string =>
      `${group} always uses ${protocol}`,
    inheritFromGroup: "Leave blank to use the group's setting",
    keyNotReachedNote:
      "The group key does not apply: this model's base URL is not on the group's endpoint",
    details: "Details",
    keyFromGroup: "Inherited group key",
    oauthKey: "Connect",
    connectedStatus: "Connected",
    notConnectedStatus: "Not connected",
    syncModels: "Sync models",
    reconnect: "Reconnect",
    disconnect: "Disconnect",
    disconnectConfirm: (label: string): string =>
      `Disconnect ${label}? This deletes the group key; models that use it stop working, models with their own key are unaffected.`,
    disconnected: (label: string): string => `Disconnected ${label}`,
    connectDefaultSwitchTitle: "Switch default model",
    connectDefaultOffer: (group: string, current: string, model: string): string =>
      `${group} is connected. The current default model, ${current}, is not in this group. Switch to ${model}? New Sessions will use it by default.`,
    connectDefaultOfferUnset: (group: string, model: string): string =>
      `${group} is connected. Make ${model} the default model? New Sessions will use it by default.`,
    connectDefaultSwitch: "Switch",
    connectDefaultKeep: "Keep current",
    connectDefaultSet: "Set as default",
    connectDefaultNotNow: "Not now",
    modelInGroup: (name: string, group: string): string => `${name} (${group})`,
    /**
     * A group's account balance in its header (and pinned beside the user name): the sentence
     * spoken behind the amount names the group, the vendor's own figures and the time of the
     * reading. `amounts` and `time` are already formatted.
     */
    balanceTitle: (label: string, amounts: string, time: string): string =>
      `${label} balance ${amounts}, read at ${time}`,
    balanceRefresh: "Refresh balance",
    balanceUpdatedAt: (time: string): string => `Updated: ${time}`,
    balanceFailed: (reason: string): string => `Update failed: ${reason}`,
    /** Added to the tooltip when the vendor says the account cannot make requests (DeepSeek's is_available). */
    balanceUnavailable: "The account cannot make requests right now; its balance may be too low",
    /** Why no balance could be read, by the server's code: the reason after balanceFailed's prefix. */
    balanceErrors: {
      no_key: "no API key to read it with",
      upstream_failed: "the provider returned no balance",
      unsupported: "this group has no balance to read",
    } as Record<string, string | undefined>,
    /** Appended when the vendor answered with an HTTP error. */
    balanceStatus: (status: number): string => ` (HTTP ${status})`,
    /** The balance menu's pin: keeps it beside the user name at the sidebar's bottom-left, one at a time. */
    pinBalance: "Pin to bottom-left",
    unpinBalance: "Unpin",
    /** The banner above every group: TokenDance's own connect flow, pitched as the way to skip keys. */
    tokenDanceBanner: "Connect your TokenDance wallet — no model keys to set by hand",
    oauthTitle: (label: string): string => `Authorize a new ${label} API key`,
    oauthIntro: (label: string, n: number): string =>
      `A new API key will be created on your ${label} account and set as this group's key, which ${n === 1 ? "1 model uses" : `${n} models use`}; models with a key of their own are unaffected.`,
    oauthAuthorize: "Open authorization page",
    oauthWaiting: "Waiting for the authorization to finish in the other tab…",
    /**
     * The dialog's own report once the key has landed. It names the provider as well as the
     * count, because the user is reading it after a trip to another tab and may not remember
     * which authorization they just finished.
     */
    oauthAppliedBody: (provider: string, n: number): string =>
      `Authorized. The ${provider} group key is set, and ${n === 1 ? "1 model uses" : `${n} models use`} it — ready to go.`,
    oauthManualSwitch: "Page can't redirect back? Enter the code by hand",
    oauthCallbackSwitch: "Go back to the automatic redirect",
    oauthCallbackUnreachable:
      "The authorization page can't redirect back to this machine. Open it, then paste the one-time code it shows you.",
    oauthStalled:
      "You're back, but the authorization hasn't arrived. The page may not have been able to redirect here.",
    oauthStalledAction: "Enter the code by hand",
    oauthManualHint: "Open the authorization page, then paste the one-time code it shows you here.",
    oauthCodeLabel: "Authorization code",
    oauthSubmitCode: "Submit code",
    oauthTimedOut: "The authorization never came back. Enter the code by hand, or start again.",
    oauthRetry: "Start again",
    oauthErrors: {
      invalid_request: "The authorization request was rejected. Start again.",
      code_rejected:
        "That authorization is no longer valid: it expired or was already used. Start again.",
      upstream_failed: "The provider returned no usable key. Start again.",
      unreachable: "The provider could not be reached. Check the network and start again.",
      apply_failed:
        "A key was created but could not be saved. Authorize again, then delete the unused key in the provider's console.",
    },
    platformKeyIntro: (n: number): string =>
      `Authorization automatically obtains a Penguin Go API key and sets it as this group's key, which ${n === 1 ? "1 model uses" : `${n} models use`}; models with a key of their own are unaffected.`,
    platformKeyAppliedBody: (n: number): string =>
      `Authorized. The Penguin Go group key is set, and ${n === 1 ? "1 model uses" : `${n} models use`} it — ready to go.`,
    platformKeyStarting: "Starting authorization…",
    platformKeyApplying: "Authorization completed. Writing the key to the model group…",
    platformKeyErrors: {
      unreachable: "Penguin Go could not be reached. Check the network and start again.",
      upstream_failed: "Penguin Go could not complete authorization. Start again.",
      invalid_key: "Penguin Go returned no usable API key. Start again.",
      expired: "The authorization expired. Start again.",
      locked: "The authorization was locked. Start again.",
      already_delivered: "That authorization was already delivered. Start again.",
      apply_failed:
        "The API key was received but could not be written to the model group. Retry without authorizing again.",
    },
    // ModelScope goes through the authorization bridge: the harness never talks to ModelScope
    // itself, and the bridge holds the client secret that buys an api-inference token. The
    // access token is written as the group key; the refresh token stays in the server DB.
    modelScopeKeyIntro: (n: number): string =>
      `Authorization automatically obtains a ModelScope API token and sets it as this group's key, which ${n === 1 ? "1 model uses" : `${n} models use`}; models with a key of their own are unaffected. Later requests renew it silently on the server, and repeated renewal failures prompt you to authorize again.`,
    modelScopeKeyAppliedBody: (n: number): string =>
      `Authorized. The ModelScope group token is set, and ${n === 1 ? "1 model uses" : `${n} models use`} it — ready to go.`,
    modelScopeKeyErrors: {
      unreachable:
        "The authorization bridge could not be reached. Check the network and start again.",
      upstream_failed: "The bridge could not complete authorization. Start again.",
      invalid_key: "The bridge returned no usable API token. Start again.",
      expired: "The authorization expired. Start again.",
      locked: "The authorization was locked. Start again.",
      already_delivered: "That authorization was already delivered. Start again.",
      apply_failed:
        "The API token was received but could not be written to the model group. Retry without authorizing again.",
    },
    providerEnvNotes: {
      zhipu:
        "Defaults to the Z.AI global endpoint (api.z.ai); for a bigmodel.cn key, set ZAI_BASE_URL=https://open.bigmodel.cn/api/paas/v4 beside it, or enter the key here with that base URL",
      moonshot:
        "Defaults to the China endpoint (api.moonshot.cn); for a platform.kimi.com key, set MOONSHOT_BASE_URL=https://api.moonshot.ai/v1 beside it, or enter the key here with that base URL",
    },
    envBaseUrlNote: (defaultBaseUrl: string, envBaseUrlKey: string): string =>
      `Requests go to ${defaultBaseUrl}, or to ${envBaseUrlKey} when it is set`,
    confirmVisionModelTitle: "Set as proxy vision model",
    confirmVisionModel: (name: string): string =>
      `Make "${name}" the proxy vision model? Models without vision will read images through it when they call read_file.`,
    addAction: "Add",
    confirmCancelPromotionTitle: "Cancel promotion",
    confirmCancelPromotion: (name: string, pct: number): string =>
      `Saving ends the ${pct}% promotion on "${name}": a changed price or model identity cancels it. Save anyway?`,
    confirmDefaultTitle: "Set as default model",
    confirmDefault: (name: string): string =>
      `Make "${name}" the default model? New sessions will use it by default.`,
    default: "Default",
    setDefault: "Set as default model",
    remove: "Delete model",
    readOnlyHint: "Members have read-only access; only owners can change models and credentials",
    empty: "No models configured yet",
    noKey: "No key",
    readFromEnv: "Read from environment variable",
    showModelsWithoutKey: (n: number): string =>
      `Show model${n === 1 ? "" : "s"} without a key (${n})`,
    modelIdExists: "This model id already exists",
    pricingAllOrNone: "Fill all three prices",
    pricingInvalid: "Must be a number",
    contextWindowInvalid: "Must be a number",
  },

  memory: {
    desc: "Long-term memory across Sessions (stored in agent_state/memory/): the agent saves what is worth keeping as it works, and you can also just ask it to remember something. User memory applies to all of this agent's sessions; workspace memory is kept per workspace. Memory edits are made by the agent in chat. Turning the switch off only stops memory from being used and deletes nothing.",
    enable: "Enable memory",
    userScope: "User memory",
    templateMissing:
      "The prompt template has no {{MEMORY}} placeholder, so memory never enters the context.",
    insertPlaceholder: "Insert the {{MEMORY}} placeholder",
    insertPlaceholderDone: "Inserted",
    promptSection: "Memory prompt",
    promptSectionHint:
      "What the template's {{MEMORY}} placeholder expands to. The main prompt is injected into every session; the workspace addendum only in sessions with a persistent workspace.",
    promptLabel: "Main prompt",
    workspacePromptLabel: "Workspace addendum",
    /**
     * Memory-prompt placeholder reference; a chip inserts into whichever field was focused
     * last. The two indexes plus the workspace directory — the user directory stays a literal
     * pattern in the prompt, resolvable from the Environment section.
     */
    promptPlaceholders: [
      [
        "{{USER_MEMORY_INDEX}}",
        "Content of the user MEMORY.md index (at most 200 lines and 25,000 characters total)",
      ],
      [
        "{{WORKSPACE_MEMORY_INDEX}}",
        "Content of the workspace MEMORY.md index (at most 200 lines and 25,000 characters total); effective only in the workspace addendum",
      ],
      [
        "{{WORKSPACE_MEMORY_DIR}}",
        "Absolute path of the current workspace's memory directory; effective only in the workspace addendum",
      ],
    ],
    insertToken: "Insert at the cursor",
    itemCount: (n: number): string => (n === 1 ? "1 item" : `${n} items`),
    emptyScope:
      "No memories for this Workspace yet — the agent saves what is worth keeping as it works",
    emptyUserScope: 'No user memories yet — say "remember …" in a chat and the agent will save it',
    add: "Add",
    addScopeLabel: (scope: string): string => `Add to ${scope}`,
    addTitle: "Add memory",
    addWhy:
      "The agent organizes and saves memories in a chat: fill in the content, open a new conversation, and the agent does the rest.",
    addContentLabel: "Content or source to remember",
    addContentPlaceholder: "Paste the content to remember, or a file path / URL",
    /** Prefilled draft for the add-via-chat flow, per scope kind; the required content follows on the next line. */
    addPromptLead: {
      user: "Please turn the following into memories in user memory:",
      workspace: "Please turn the following into memories in this workspace's memory:",
    },
    view: "View",
    edit: "Edit",
    editTitle: "Edit memory",
    editWhy:
      "Content edits are made by the agent in a chat: confirm the prompt to open a new conversation, and the agent updates the memory file and its MEMORY.md index together.",
    editRequirementLabel: "What to change",
    editRequirementPlaceholder: "Describe the change — you can finish it in the chat",
    editPromptLabel: "Prompt preview",
    editCopyPrompt: "Copy prompt",
    editOpenChat: "Open a new chat",
    delete: "Delete",
    deleteTitle: "Delete this memory?",
    deleteConfirm: (name: string): string =>
      `This deletes "${name}" and removes its index line from MEMORY.md. This cannot be undone.`,
    deleteWithFilesConfirm: (name: string, files: number): string =>
      `This deletes "${name}", the ${files === 1 ? "file" : `${files} files`} it keeps, and its index line in MEMORY.md. This cannot be undone.`,
    deleteDone: "Deleted",
    /** Count of the files a memory keeps in its folder, beside its title. */
    fileCount: (n: number): string => (n === 1 ? "1 file" : `${n} files`),
    keptFiles: "Files",
    keptFilesHint:
      "Files this memory keeps in its folder of the same name: scripts the agent reuses and what they need, each described in the memory with how to run it. Every later session of this agent may run them through the shell, under that session's sandbox and approvals, and every Project member can read them. Look at a script before you rely on it.",
    orphanFiles: "Files without a memory",
    orphanFilesHint:
      "A folder with no memory of its name beside it, usually left behind when its memory was deleted. Its files are listed here so none is hidden; delete them here, or ask the agent to tidy up.",
    backToMemory: (title: string): string => `Back to "${title}"`,
    deleteFileTitle: "Delete this file?",
    deleteFileConfirm: (path: string): string =>
      `This deletes ${path}. Whatever the memory's text says about it stays until the agent updates it. This cannot be undone.`,
    /** Prefilled draft for the edit-via-chat flow; the user completes the trailing requirement line before sending. */
    editPromptLead: (title: string): string => `Please update a memory: ${title}`,
    editPromptTail: "What to change: ",
    exportScope: "Export",
    exportScopeHint:
      "Download this group's folder — every memory, the files each keeps and MEMORY.md — as a zip",
    exportScopeLabel: (scope: string): string => `Export ${scope}`,
    importScope: "Import",
    importScopeHint: "Restore memories into this group from an exported zip",
    importScopeLabel: (scope: string): string => `Import into ${scope}`,
    importTitle: "Import memories",
    importWhy:
      "Reads a memory group exported from this or another agent: a zip of the group's folder, holding its memories, the files each keeps and its MEMORY.md index. A JSON file an earlier version exported still imports.",
    importModeLabel: "When this group already has a memory of the same name",
    importModeSkip: "Keep the one that is here",
    importModeSkipHint: "Adds only what this group does not have. Nothing here is lost.",
    importModeOverwrite: "Take the file's version",
    importModeOverwriteHint:
      "A memory taken from the file brings its files too, in place of this one's. Memories the file does not carry are left alone.",
    importModeReplace: "Replace the whole group",
    importModeReplaceHint:
      "Every memory the file does not carry is deleted with its files, and so is every folder no memory keeps.",
    importAction: "Import",
    importInvalidFile: "This file is not a memory export.",
    importEmptyFile: "This file carries no memories.",
    importConfirmTitle: "Confirm the import",
    importWillOverwrite: (names: string[]): string =>
      `${names.length === 1 ? "1 memory" : `${names.length} memories`} will be overwritten: ${names.join(", ")}`,
    importWillRemove: (names: string[]): string =>
      `${names.length === 1 ? "1 memory" : `${names.length} memories`} will be deleted: ${names.join(", ")}`,
    importWillReplaceIndex: "The group's MEMORY.md index will be replaced.",
    importIrreversible: "This cannot be undone.",
    importDone: (added: number, overwritten: number, removed: number): string =>
      `Imported: ${added} added, ${overwritten} replaced, ${removed} deleted`,
    importNothingNew: "Nothing to import — this group already has every memory in the file",
  },

  vault: {
    desc: "Environment variables owned by this agent (stored in agent_state/.vault.toml), injected into the environment of its shell commands (exec_command); key names are shared with the model, values never enter the model context. Subagents use their own vaults and do not inherit this one. Saved changes take effect from the next task (a task already running is unaffected).",
    key: "Name",
    value: "Value",
    valueMasked: "Value (masked)",
    add: "Add",
    addTitle: "Add variable",
    remove: "Remove",
    deleteTitle: "Delete variable",
    deleteConfirm: (key: string): string =>
      `Delete variable "${key}"? Its value cannot be recovered.`,
    overwriteTitle: "Overwrite existing variable",
    overwriteConfirm: (key: string): string =>
      `"${key}" already exists — saving will overwrite its value, which cannot be recovered.`,
    empty: "No variables configured yet",
    readOnlyHint: "Members are read-only; only the owner can edit the vault",
    keyHint: "Letters, digits and underscores; must not start with a digit",
    keyInvalid: "Invalid name: only letters, digits and underscores, not starting with a digit",
    aiAddTitle: "Add secrets with AI",
    aiAddIntro:
      "A secret value typed here is sent to the model provider, recorded in the conversation's Trace, and shown again in the command the agent runs. The safer way is to let AI create only the key names and tell you what each is for, then fill in the values in the vault by hand.",
    aiAddPlaceholder: "Ask which API keys this agent needs, or name the keys to create…",
    aiAddExamples: [
      {
        key: "audit",
        label: "Find the keys this agent needs",
        description: "Key names now, values filled in by hand",
        prompt:
          "Check which API keys this agent's installed skills need, create the key names now, and tell me what each one is for and where to apply for it — I will fill in the values in the vault myself.",
      },
      {
        key: "rotate",
        label: "Reset an expired token",
        description: "Clears the value; you paste the new one",
        prompt:
          "GH_TOKEN has expired. Reset it to a placeholder value and tell me where to issue a new one — I will paste the new token in the vault myself.",
      },
      {
        key: "endpoint",
        label: "Connect an internal service",
        description: "Address set now, token left for you",
        prompt:
          "This agent will call our internal Gitea at https://git.example.com. Set GITEA_BASE_URL to that address, create GITEA_TOKEN with a placeholder value, and tell me where to issue the token.",
      },
    ],
    aiAddTail: (agentId: string, projectId: string): string =>
      [
        `Use the penguin-config skill to write the secrets above into the vault of agent ${agentId} (Project ${projectId}):`,
        "- Every command below carries `--root <data root>`, the parent directory of the App Data Dir in your Environment section. Your command environment does not name that root, so a command without `--root` writes into a different one and this agent's vault stays empty.",
        `- Run \`penguin config vault set --key <NAME> --value <value> --agent-id ${agentId} --project-id ${projectId} --root <data root>\` once per secret; when only the key name is wanted, store the placeholder value TODO and tell me what the key is for and where to apply for it.`,
        "- Never repeat a value back in your reply, and never read .vault.toml.",
        `- Finish with \`penguin config vault list --agent-id ${agentId} --project-id ${projectId} --root <data root>\` to list the key names.`,
      ].join("\n"),
    /** Prompt-injection controls (toggle card / template alert / prompt editor), mirroring the memory tab's set. */
    injection: {
      enable: "Enable vault",
      templateMissing:
        "The prompt template has no {{VAULT}} placeholder, so the vault section never enters the context.",
      legacyTemplate:
        "The template still carries the legacy hardcoded # Vault section: one-click migration replaces it in place with the {{VAULT}} placeholder, wording unchanged, after which it is editable below.",
      insertPlaceholder: "Insert the {{VAULT}} placeholder",
      migrate: "Migrate to the {{VAULT}} placeholder",
      promptSection: "Vault prompt",
      promptSectionHint:
        "What the template's {{VAULT}} placeholder expands to; nothing is injected when the toggle is off or the template lacks the placeholder.",
      promptLabel: "Prompt",
      promptPlaceholders: [
        [
          "{{VAULT_KEYS}}",
          'Vault key-name list (one "- KEY" line per key, names only — values are never injected; empty when no keys)',
        ],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },

  schedule: {
    desc: "Scheduled tasks (agent_state/schedule/*.toml): the prompt is sent to the target Session on schedule; files can also be edited by hand, and changes made here take effect immediately.",
    readOnlyHint: "Members are read-only; only the owner can modify schedules",
    colStatus: "Status",
    colPeriod: "Period",
    colTarget: "Target",
    colFireTimes: "Next / last fired",
    colQueued: "Queue",
    statusNames: {
      active: "Active",
      disabled: "Disabled",
      expired: "Expired",
      done: "Done",
      missed: "Missed",
      invalid: "Invalid",
    } as Record<string, string>,
    queued: "Queued",
    once: "One-off",
    newSession: "New session",
    invalidFiles: "Files that failed to parse (skipped by the scheduler)",
    empty: "No scheduled tasks yet",
    enable: "Enable",
    disable: "Disable",
    addTitle: "New scheduled task",
    editTitle: (name: string): string => `Edit scheduled task "${name}"`,
    nameHint: "The file name (without .toml); cannot be changed later",
    prompt: "Prompt",
    enabled: "Enabled",
    startAt: "Start at",
    endAt: "End at",
    period: "Period",
    periodPlaceholder: "30m / 12h / 7d; leave empty for a one-off task",
    target: "Target",
    targetNew: "New session each time",
    targetSession: "Bound Session",
    sessionId: "Session",
    /** Bind-Session picker (searchable dropdown): trigger placeholder, search box, and empty states. */
    chooseSession: "Choose a Session to bind",
    sessionSearch: "Search title or Session id…",
    sessionNoMatch: "No matching Session",
    sessionEmpty: "This agent has no Sessions yet",
    workspace: "Workspace",
    model: "Model",
    modelDefault: "Project default",
    deleteTitle: "Delete scheduled task",
    deleteConfirm: (name: string): string => `Delete scheduled task "${name}"?`,
    /** Toasts after a write. A schedule fires on its own clock, so none of them mentions when a conversation picks the change up: there is nothing to pick up. */
    toastSaved: "Scheduled task saved",
    toastEnabled: "Scheduled task enabled",
    toastDisabled: "Scheduled task disabled",
    /** The form's target line when it is pinned to one Session (the chat dock panel). */
    targetThisSession: "This conversation",
    /** The chat dock's scheduled-tasks panel (features/schedules/schedule-panel.tsx): the current Session's tasks. */
    panelTitle: "Scheduled tasks",
    panelSubtitle:
      "Ask the agent to run tasks, send reminders or monitor for updates on a schedule",
    panelSearchPlaceholder: "Search scheduled tasks",
    filterAll: "All",
    filterActive: "Active",
    filterPaused: "Paused",
    panelEmpty: "No scheduled tasks in this conversation yet",
    panelNoMatch: "No matching scheduled tasks",
    /** The panel's body on the draft page, where no Session exists yet. */
    panelDraftEmpty: "Send the first message, then schedule tasks for this conversation",
    /** Accessible name of a row's overflow menu (edit / delete). */
    rowActions: "More actions",
    /** The human schedule line under a task's name (schedule-describe.ts). */
    human: {
      everyDay: (time: string): string => `Every day at ${time}`,
      /** `weekday` is the locale's short weekday name (周一 / Monday). */
      everyWeek: (weekday: string, time: string): string => `Every ${weekday} at ${time}`,
      everyDays: (n: number, time: string): string => `Every ${n} days at ${time}`,
      everyHours: (n: number): string => (n === 1 ? "Every hour" : `Every ${n} hours`),
      everyMinutes: (n: number): string => `Every ${n} minutes`,
      /** A one-off task and when it fires. */
      once: (when: string): string => `One-off · ${when}`,
      next: (when: string): string => `Next: ${when}`,
      today: (time: string): string => `today ${time}`,
      tomorrow: (time: string): string => `tomorrow ${time}`,
      /** `monthDay` is formatMonthDay's output (9月3日 / Sep 3). */
      onDate: (monthDay: string, time: string): string => `${monthDay}, ${time}`,
      onDateWithYear: (year: number, monthDay: string, time: string): string =>
        `${monthDay}, ${year}, ${time}`,
    },
    /** The "Create with AI" surfaces: the dock panel prefills this conversation's composer, the settings tab a new conversation's. */
    aiCreateTitle: "Create a scheduled task with AI",
    aiCreateInSessionDesc:
      "Describe what to schedule; the agent creates it in this conversation and confirms the time it set.",
    aiCreateDesc:
      "Describe what to schedule; the agent creates it for this agent in a new conversation and confirms the time it set.",
    /** The in-Session dialog's lead line (replaces the kit's "in a new conversation" wording). */
    byAgentInSession: (name: string): string => `Done by "${name}" in this conversation`,
    /** The in-Session dialog's one exit (the kit's aiCreate.editInChat opens a NEW conversation; this one fills the composer already on screen). */
    editInSession: "Edit in this conversation",
    /** Instruction tail appended to the in-Session dialog's draft (composeAiPrompt); the model binds the task to this Session. */
    aiCreateInSessionTail:
      "Create the request above as a scheduled task bound to this Session: write a TOML file under agent_state/schedule/ with `session_id` set to this Session's id (see the Environment section), a semantic file name and `start_at`; add `period` when it repeats and `end_at` when the request has a natural end. Then confirm the schedule you set in one line.",
    /**
     * Instruction tail of the settings tab's dialog: the task is created for one agent, in a
     * new Session unless the user names one. The CLI form spells every flag, `--agent-id`
     * above all: the prompt runs in a conversation with the Project's default agent, so the
     * server injects THAT agent into PENGUIN_AGENT_ID, and an `add` without the flag writes
     * the task into the wrong agent's schedule directory. The TOML keys are named only in
     * the file branch, so they are never read as flags of the command beside them.
     */
    aiCreateTail: (agentId: string): string =>
      `Create this scheduled task for agent \`${agentId}\`. Either run \`penguin schedule add <name> --agent-id ${agentId} --prompt "<the request>" --start-at <future ISO 8601, or now with --period>\`, adding \`--period <30m | 12h | 7d>\` when it repeats and \`--end-at <ISO 8601>\` when the request has a natural end — without \`--agent-id\` the task lands on whichever agent is running this conversation rather than on that one; or write the TOML file under that agent's agent_state/schedule/ yourself, with a semantic file name and the \`start_at\`, \`period\` and \`end_at\` keys. Use the new-Session mode unless the user names a Session. Then confirm the schedule you set in one line.`,
    /** The suggestion rows (name / schedule hint / one-line description) and the prompt each prefills — one phrased for this conversation, one for an agent as a whole. */
    suggestionsTitle: "Suggestions",
    suggestions: {
      dailyBrief: {
        name: "Daily brief",
        hint: "Weekdays at 08:00",
        description: "Yesterday's progress and today's to-dos, summarized",
        prompt:
          "Every weekday at 8:00 AM, give me a brief: yesterday's progress in this conversation and today's to-dos",
        agentPrompt:
          "Every weekday at 8:00 AM, produce a brief: yesterday's progress and today's to-dos",
      },
      weeklyReview: {
        name: "Weekly review",
        hint: "Fridays at 16:00",
        description: "Turn the week's work into a status update",
        prompt: "Every Friday at 16:00, turn this week's work into a status update",
        agentPrompt: "Every Friday at 16:00, turn this week's work into a status update",
      },
      followUp: {
        name: "Follow-up reminder",
        hint: "One-off",
        description: "A reminder to follow up on something, at the time you name",
        prompt: "Tomorrow at 10:00, remind me to follow up on X",
        agentPrompt: "Tomorrow at 10:00, remind me to follow up on X",
      },
      monitor: {
        name: "Monitor for updates",
        hint: "Every 6 hours",
        description: "Check a page or data source for changes on a schedule",
        prompt: "Every 6 hours, check <url> for updates and tell me what changed",
        agentPrompt: "Every 6 hours, check <url> for updates and report what changed",
      },
    },
    /** Prompt-injection controls (toggle card / template alert / prompt editor), mirroring the memory tab's set. */
    injection: {
      enable: "Enable schedules",
      templateMissing:
        "The prompt template has no {{SCHEDULES}} placeholder, so the scheduled-tasks section never enters the context.",
      insertPlaceholder: "Insert the {{SCHEDULES}} placeholder",
      promptSection: "Schedules prompt",
      promptSectionHint:
        "What the template's {{SCHEDULES}} placeholder expands to — teaches the model to manage scheduled tasks with its file tools; nothing is injected when the toggle is off or the template lacks the placeholder.",
      promptLabel: "Prompt",
      promptPlaceholders: [
        [
          "{{SCHEDULE_LIST}}",
          'Current task-name list (one "- name" line per task; an empty-roster note when none exist)',
        ],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },

  /** Plugin library page (features/plugins/plugins-page.tsx): one card per library plugin, installed on agents as a whole. */
  plugins: {
    builtin: "built in",
    builtinHint:
      "Ships with this build: installing it downloads nothing, and it loads only once you install it.",
    /** An index entry this machine cannot install, and why: the channels it is missing from. */
    cannotInstallHere:
      "Can't be installed here: it is not in this build or this machine's plugin store, and its index entry names no integrity to check a download against.",
    installedRestart: "restart to load",
    stateFailed: "failed to load",
    /** A module plugin the running build cannot run at all: it needs a module or interface this build lacks. */
    stateDisabled: "disabled on this build",
    /** Under a running row: this build has no slot for part of what the plugin contributes. */
    runsPartly: (reason: string) => `Part of it is not in use on this build: ${reason}`,
    /** Page notice while this build cannot fully run a listed plugin. */
    unsatisfiedNotice: (n: number) =>
      n === 1
        ? "This build cannot fully run 1 installed plugin. Its row says why."
        : `This build cannot fully run ${n} installed plugins. Their rows say why.`,
    /** The notice's action: filters the list down to those rows. */
    unsatisfiedShow: "Show",
    /** Page notice while Settings › Plugins narrows the list to the incompatible plugins. */
    incompatibleOnlyNotice: "Only incompatible plugins are shown.",
    /** That notice's action: turns the filter off. */
    incompatibleOnlyShowAll: "Show all",
    repair: "Fix with AI",
    repairTitle: (name: string) => `Fix ${name} with AI?`,
    repairBody: (name: string) =>
      `A new chat opens in a temporary workspace, with a prompt to repair ${name} already written. Nothing is sent until you send it.`,
    repairOpen: "Open the chat",
    repairNoAgent: "This Project has no Agent to hand the repair to.",
    /** The repair prompt written into the new chat's composer; the user reads and sends it. */
    repairPrompt: (name: string, disabled: boolean, reason: string) =>
      [
        `The plugin \`${name}\` is installed on this server, but the running build cannot ${
          disabled
            ? "run it: it is disabled."
            : "fully run it: part of what it contributes is not in use."
        }`,
        `The platform's reason:\n${reason}`,
        "Find out why this build and the plugin disagree, then fix it. Installed plugins are under the server's data root in `plugins/node_modules/`; a plugin that ships with the build is under the build's own `plugins/` directory. The usual fixes are installing a version of the plugin that matches this build, or changing the plugin so it no longer needs what this build lacks. If only a newer build of the server can fix it, say so and change nothing.",
        "Tell me what you intend to change before you change an installed plugin.",
      ].join("\n\n"),
    replacesLabel: "replaces",
    restartPending:
      "A listed plugin is not running and this server could not apply it without a restart: restart the server to load it.",
    uninstall: "Remove",
    install: "Install",
    installing: "Installing…",
    /** A channel install's download: the percent while the total is known, a pulse before that. */
    downloading: (percent: number | null) =>
      percent === null ? "Downloading…" : `Downloading ${percent}%`,
    /** The Project-level install: the plugin is listed, and running unless the row says otherwise. */
    deploymentInstalledToast: (name: string) => `Installed ${name}`,
    /** Listed, but the process could not load it: the reason, not a success. */
    deploymentFailedToast: (name: string, reason: string) => `${name} failed to load: ${reason}`,
    /** A server module's install / removal confirm: what it does, then what it costs, in small type below. */
    applyConfirmInstall: (name: string) => `Install ${name}`,
    applyConfirmRemove: (name: string) => `Remove ${name}`,
    applyConfirmInstallBody: (name: string) =>
      `Installs ${name} on the whole server, shared by every Project.`,
    applyConfirmRemoveBody: (name: string) =>
      `Removes ${name} from the server; it stays while another Project still uses it.`,
    applyConfirmWarning: (install: boolean) =>
      `${install ? "Installing" : "Removing"} reloads the server's plugins, which stops the agent runs in progress in every Project.`,
    pageTitle: "Plugins",
    /** The header's machine picker: which machine's plugins the page shows and edits. */
    viewMachine: "Machine",
    thisServer: "This server",
    /** A row the Project lists for a machine that has not reported it running yet. */
    notSynced: "not on that machine yet",
    /** The tag on a row the shared table lists, and its tooltip (Remove is unavailable on it). */
    sharedTag: "Shared by all machines",
    sharedHint: "Managed in the Project config for every machine; it cannot be removed here.",
    machineUnreadable: (name: string, reason: string) =>
      `Could not read what ${name} runs: ${reason}`,
    /** A machine out of reach, as the header's machine picker lists it. */
    machineOutOfReach: (machine: string) => `${machine} (out of reach)`,
    /** A manage-installs row whose machine has not answered yet: its button waits for it. */
    waitingFor: (machine: string) => `Waiting for ${machine} to answer`,
    /** The header button (admin only) that opens the Settings dialog on its Plugins page. */
    openSettings: "Settings",
    pageDesc:
      "Every plugin, by category. Plugins of skills and/or a hook package ship with this build and are installed on agents; server-module plugins, such as the Agent Sandbox backends, are installed on the whole server by an admin.",
    /** The grouping select: its accessible name, and its options, each a phrase that says what it does. */
    groupByLabel: "Group by",
    groupBy: {
      category: "Group by category",
      status: "Group by status",
      kind: "Group by content",
      none: "No grouping",
    },
    /** What a plugin carries: the section titles of the grouping by content. */
    kindLabel: {
      workbenches: "Workbenches",
      skills: "Skills",
      hooks: "Hooks",
      mcp: "MCP servers",
      modules: "Server modules",
    },
    /** The category of the sandbox backends, and of a plugin whose category the page does not know. */
    sandboxCategory: "Agent Sandbox",
    otherCategory: "Other",
    /** A plugin's install status: the word beside the status glyph, and the grouping's section titles. */
    status: {
      update: "Update available",
      installed: "Installed",
      restart: "Restart to load",
      failed: "Failed to load",
      "not-here": "Not on this server",
      incompatible: "Incompatible",
      available: "Available",
    },
    /** What a status means for this plugin, on hover over its glyph. */
    statusHint: {
      libraryInstalled: "An agent in this Project has it",
      libraryAvailable: "No agent in this Project has it yet",
      update: (n: number) =>
        n === 1
          ? "1 agent's copy is behind the library"
          : `${n} agents' copies are behind the library`,
      moduleInstalled: "Installed on the server and loaded",
      moduleAvailable: "Not installed on the server",
      restart: "Installed; loads after a server restart",
      failed: (reason: string) => `Failed to load: ${reason}`,
      elsewhere: (machines: string) => `Runs only on ${machines}, not on this server`,
      unsynced: "Installed, not on that machine yet",
      /** Appended to a library status counted with Agents on a machine out of reach. */
      lastSeenOn: (n: number) =>
        n === 1
          ? " (incl. 1 agent on a machine out of reach, as last seen)"
          : ` (incl. ${n} agents on machines out of reach, as last seen)`,
    },
    noMatch: "No plugin matches that.",
    /** The description of a shipped package the registry has no entry for. */
    shippedNoEntry: "Ships with this build; the registry has no entry for it yet.",
    /** In place of the description of a package that carries none. */
    noDescription: "No description",
    /** The description of an installed package that neither the registry lists nor the build ships. */
    noEntry: "The registry has no entry for it.",
    /** The description while the registry's request has failed: no claim about entries at all. */
    registryUnavailable: "The plugin registry is unavailable.",
    /** The state of a registry entry for other platforms than the machine in view's. */
    otherPlatform: (platforms: string): string => `for ${platforms} only`,
    /** Why Install is unavailable on such a row. */
    otherPlatformHint: (platforms: string): string =>
      `Runs only on ${platforms}, not on this machine's platform. Pick a machine of that platform to install it there.`,
    /** The "built in" tag on a library plugin: it ships with the build and needs no download. */
    libraryBuiltinHint: "Ships with this build; install it to an agent to use it there.",
    pluginCount: (n: number): string => (n === 1 ? "1 plugin" : `${n} plugins`),
    searchPlaceholder: "Search plugins",
    /** Sections of the plugin detail dialog: the description (and the package's README), then the files it installs. */
    detailDescription: "About",
    detailFiles: "Files",
    detailSkills: "Skills",
    detailWorkbenches: "Workbenches",
    uninstallWorkbenchRecords: "Its workbenches and saved records will also be deleted.",
    detailHooks: "Hooks",
    detailMcpServers: "MCP servers",
    /** The detail dialog's links to the package's homepage and repository: their names and hover hints. */
    detailHomepage: "Homepage",
    detailRepository: "Repository",
    /** In place of the README of a package that is not on this server. */
    readmeAfterInstall: "The README shows once the plugin is installed",
    /** The tag of a plugin an admin installed on this server (not shipped with the build). */
    installedOnServer: "installed on server",
    installedOnServerHint: "Installed on this server by an admin; it does not ship with the build.",
    /** The tag of a plugin linked in from a local directory (penguin plugin link). */
    linkedTag: "link",
    linkedHint: (dir: string) =>
      `Linked from a local directory: ${dir}. Edits apply on the next load.`,
    /** The detail line naming the directory a link points at. */
    linkedDirectory: "linked directory",
    /** The detail dialog's export (any member) and delete (admin, a package installed on the server). */
    exportPlugin: "Export",
    exportPluginHint:
      "Download the plugin's package as a zip, which another server imports as it is with Import plugin",
    deletePlugin: "Delete",
    deleteConfirmTitle: (name: string) => `Delete ${name} from the server`,
    deleteConfirmBody: (name: string) =>
      `${name} leaves the server and the plugin library; the copies of its skills and hooks installed on agents stay.`,
    deletedToast: (name: string) => `Deleted ${name} from the server`,
    /** The import dialog (admin): a tab for each way in — npm, a link, a zip, or an Agent in a chat. */
    importDestination: "Server plugin library",
    importPlugin: "Import plugin",
    importServerWide: "A plugin is installed on the whole server and shared by every Project.",
    importTabs: {
      npm: "npm",
      link: "Link",
      zip: "Zip",
      agent: "Agent",
    },
    /** The npm tab: a package name, which the server installs from the registry itself. */
    importNpmWhy:
      "An npm package name, which may carry a version, range or tag; the server installs it from the npm registry.",
    importNpmLabel: "npm package name",
    importNpmPlaceholder: "@scope/name or name@1.2.0",
    importNpmInvalid: "Enter an npm package name. Use Link for URLs or Agent for other sources.",
    /** The link tab: an https link npm fetches, from wherever the server's network reaches. */
    importLinkWhy:
      "An https link to a git repository or a tarball; the server fetches and installs it — from any https address you give, internal ones included.",
    importLinkLabel: "Link",
    importLinkPlaceholder: "https://github.com/… or github:owner/repo",
    importLinkInvalid:
      "Enter a repository or tarball link. Use npm for package names or Agent for other sources.",
    /** A folder or a file inside a repository on the link tab, and the action that hands it to the agent tab. */
    importLinkSubpath: "Use Agent for a folder or file inside a repository.",
    importLinkAskAgent: "Ask an agent",
    importCost:
      "Plugins with server modules reload server plugins, stopping active agent runs in all Projects.",
    /** On the npm, link and zip tabs: what installing runs, said plainly. */
    importScriptsRun: "Install scripts run on the server. Use a trusted source.",
    importAgentWhy:
      "The agent reviews the source, converts it if needed, and installs it with penguin plugin install. Codex and Claude Code plugins are supported.",
    importSourceLabel: "Plugin source",
    importSourcePlaceholder: "Link, local path, or description",
    importSourceToken: "<plugin source>",
    /** The prompt's first sentence, by what kind of source was pasted (plugin-import-prompt.ts). */
    importPromptLead: {
      link: (source: string) => `Install the PenguinHarness plugin at ${source} on this server.`,
      localPath: (source: string) =>
        `Install the PenguinHarness plugin in the local folder ${source} on this server.`,
      reference: (source: string) =>
        `Find the PenguinHarness plugin described here and install it on this server: ${source}`,
    },
    importPromptTail: (projectId: string) =>
      `A PenguinHarness plugin is an npm package: its package.json (npm's fields: name, version, description), its \`src/index.ts\`, whose decorator declares what the plugin carries — its card, its \`skills/<name>/SKILL.md\`, its MCP servers — and the \`ifaces.json\` its build writes from that, which is what the server reads. Whatever the source, before installing anything, read its package.json, its src/index.ts and every script it ships, and say what it does and what it would run; if anything looks unsafe, stop and tell me. If the source already is such a package — on npm, at an https link to a git repository or a tarball, or in a local folder (built first: \`npm install && npm run build\`) — install it with \`penguin plugin install <npm name, https link or folder> --project-id ${projectId}\`. If it is anything else — a folder or a file inside a GitHub repository, a Codex (\`.codex-plugin\`) or Claude Code (\`.claude-plugin\`) plugin, a skills repository — read the \`plugin-porting\` skill and follow it: fetch the source at a pinned commit, build the package in a scratch folder, review it, then install that folder the same way. The plugin's MCP servers (a \`.mcp.json\` or an \`mcpServers\` map) are part of it: carry them as the module's \`mcpServers\` entries, never with a secret value in the package. Report the installed name and version, the skills and MCP servers it carries, the vault keys I must set for those servers, and what you left out.`,
    importUploadDesc:
      "package.json at the zip root or in one top-level folder; exclude node_modules.",
    importUploadAction: "Choose a zip file",
    importExamples: [
      {
        key: "browser-automation",
        label: "Browser automation",
        description: "Browse pages and fill forms",
      },
      {
        key: "data-analysis",
        label: "Data analysis",
        description: "Analyze data and create charts",
      },
      {
        key: "humanizer",
        label: "Humanizer",
        description: "Remove AI writing patterns",
      },
      {
        key: "use-bento-slides",
        label: "Bento Slides",
        description: "Create presentations",
      },
    ],
    importedToast: (name: string, version: string | null) =>
      version === null ? `Installed ${name}` : `Installed ${name} ${version}`,
    importUnchangedToast: (name: string, version: string | null) =>
      `${name}${version === null ? "" : ` ${version}`} is already installed on the server`,
    /** The confirm when the zip holds another version of a package on this server (409 plugin_exists). */
    replaceTitle: "Replace the installed plugin",
    replaceBody: (name: string, installed: string, incoming: string) =>
      `${name} ${installed} is installed on the server; the zip holds ${incoming}. Replacing it moves every Project to the zip's version.`,
    replaceAction: "Replace",
    usedByAgents: (n: number): string =>
      n === 0 ? "not used yet" : n === 1 ? "used by 1 agent" : `used by ${n} agents`,
    /** Quick start's tooltip: what pressing it does, and what it does not. */
    quickStartHint:
      "Quick start: opens a draft with a demo of this plugin — nothing runs until you send it",
    quickStartInstallTitle: (plugin: string, agent: string) =>
      `Install ${plugin} on ${agent} to quick-start?`,
    quickStartAfterInstall: "Then a draft with its demo opens; nothing runs until you send it.",
    quickStartNotRunning:
      "Quick start needs the plugin running — it is waiting for a restart or failed to load",
    quickStartNeedsAdmin: "An admin installs module plugins; quick start works once it runs",
    /** The demo of a module plugin that declares none. */
    quickStartGenericText: (specifier: string) =>
      `Show me what the ${specifier} plugin does: use it on something small in this Workspace and tell me what it changed.`,
    installedToast: (plugin: string, agent: string): string => `Installed ${plugin} to ${agent}`,
    uninstalledToast: (plugin: string, agent: string): string =>
      `Uninstalled ${plugin} from ${agent}`,
    blankAgent: "New blank agent",
    blankAgentCreate: "Create and install",
    blankAgentHint: "Opens Create agent with this plugin picked",
    blankAgentCreatedToast: (agent: string): string =>
      `Created ${agent} with this plugin installed`,
    updateOutdated: (n: number): string => `Update available: update ${n} agent install(s)`,
    updateConfirmTitle: (name: string): string => `Update ${name}`,
    updateConfirmWarning: (name: string): string =>
      `Updating ${name} reinstalls the library copy over each agent's installed skill and hook files — any local edits are lost. Export a backup first if you need them.`,
    updatedToast: (plugin: string, n: number): string =>
      `Updated ${plugin} to the latest version (${n} agent(s))`,
    /** Uninstall confirmation: removing the installed copy deletes its files (local edits included). */
    uninstallConfirmTitle: (name: string): string => `Uninstall ${name}`,
    uninstallConfirmBody: (plugin: string, agent: string, withMcp: boolean): string =>
      `Uninstall ${plugin} from ${agent}? Its installed skill and hook files (local edits included)${withMcp ? " and its MCP servers" : ""} will be deleted.`,
    mcpNeedsSetup: (keys: string[]): string => `Needs setup: ${keys.join(", ")}`,
    mcpSetUpWhere: "set it in the Vault tab",
    mcpSetUpByOwner: "the Project owner sets it",
    mcpSignIn: "Sign-in (OAuth) required — not available in this version",
    mcpRunsCommand: (command: string): string =>
      `Runs ${command} on this server when an agent session starts`,
    installStdioTitle: (plugin: string, agent: string): string => `Install ${plugin} on ${agent}?`,
    installStdioBody: (server: string, command: string, machine?: string): string =>
      `Its MCP server ${server} runs ${command} on ${machine ?? "this server"} whenever a session of the agent starts.`,
    setUp: "Set up",
    setUpTitle: (plugin: string, agent: string): string => `Set up ${plugin} on ${agent}`,
    setUpDesc: "The values go into the agent's vault; its MCP servers read them when they connect.",
    setUpKeySet: "set",
    setUpKeySetHint: "Already in the vault: the MCP server receives this value",
    setUpHelpLink: "Where to get it",
    updatePartMcp: "MCP server",
    updatePartReplaced: "replaced",
    importMcpNote:
      "A plugin may carry MCP servers: a stdio server is a command that runs on this server when an agent session starts, and a remote one is an address this server connects to.",
  },

  /** The Agent settings "Plugins" tab (features/agents/plugins-tab.tsx): the agent's plugins and the parts each brought, the agent's own parts last. */
  agentPlugins: {
    /** The Plugins tab's sub-page switch: its accessible name, and each sub-page's label. */
    subNav: "Plugin sub-pages",
    subPages: {
      plugins: "Plugins",
      skills: "Skills",
      hooks: "Hooks",
      workbenches: "Workbenches",
    },
    /** Each sub-page's fold: what it holds and what its actions do. */
    desc: {
      plugins:
        "The plugins on this agent, and the ones in the library it could still take. Installing writes a plugin's skills, hook package, MCP servers and workbenches into the agent; uninstalling removes them all at once.",
      skills:
        "Every skill on this agent, whether a plugin installed it or you made or imported it. Their metadata goes into the system prompt, and the model reads the body when it needs it. Uninstalling deletes the skill's directory.",
      hooks:
        "Every hook package on this agent: scripts the harness runs at the loop's hook points, such as after every Task. Uninstalling deletes the package's directory.",
      workbenches:
        'Every workbench on this agent. Open one, reload it, look through its versions, export or remove it, or turn it off and keep its data. "Show in the App Center" puts a workbench on the App Center page as an app.',
    },
    /** The fold's second paragraph for a member: what only the owner can do on that sub-page. */
    readOnly: {
      plugins: "Only the Project owner can uninstall a plugin.",
      skills: "Only the Project owner can change Enable skills and the skills prompt.",
      hooks: "Only the Project owner can change Enable hooks.",
      workbenches:
        "Only the Project owner can change Enable workbenches and each workbench's switch.",
    },
    openMarket: "Open the Plugins page",
    /** The Plugins sub-page's two sections. */
    installedSection: "Installed",
    availableSection: "Available",
    installedEmpty: "No plugins on this agent yet.",
    libraryEmpty: "The plugin library has nothing an agent can take yet.",
    /** A plugin's status on this agent, and what it means on hover. */
    status: {
      installed: "Installed",
      update: "Update available",
      incomplete: "Incomplete",
      "not-in-library": "Not in library",
      available: "Available",
    },
    statusHint: {
      installed: "Every part of this plugin is here.",
      update: "The plugin library has a newer version. Select Update to get it.",
      incomplete: "Some parts of this plugin are missing. Select Update to put them back.",
      "not-in-library":
        "An admin removed this plugin from the plugin library, so it cannot be updated.",
      available: "This agent does not have this plugin yet.",
    },
    /** The parts the uninstall confirmation lists, one per line. */
    partSkill: (name: string) => `Skill: ${name}`,
    partHook: (name: string) => `Hook package: ${name}`,
    partMcp: (name: string) => `MCP server: ${name}`,
    partWorkbench: (name: string) => `Workbench: ${name}`,
    uninstallBody: (plugin: string, agent: string) =>
      `These parts of ${plugin} will be deleted from ${agent}, local edits included:`,
    uninstallWorkbenchData:
      "A workbench's data and versions are deleted with it. To stop using one for now, turn its switch off instead.",
    /** A part the server could not remove, and why; the rest were removed. */
    failedPart: (name: string, error: string) => `${name} (${error})`,
    uninstallPartly: (plugin: string, failed: string) =>
      `Uninstalled ${plugin}, but these parts could not be deleted: ${failed}`,
    updatedToast: (plugin: string, agent: string) => `Updated ${plugin} on ${agent}`,
    /** A plugin's detail: what of it is on this agent, by kind, and where each kind is managed. */
    onAgentTitle: "On this agent",
    partKinds: {
      skills: "Skills",
      hooks: "Hook package",
      mcpServers: "MCP servers",
      workbenches: "Workbenches",
    },
    managePart: {
      skills: "Manage in Skills",
      hooks: "Manage in Hooks",
      workbenches: "Manage in Workbenches",
      mcpServers: "Edit in Tools",
    },
    /** A part the library ships and the agent lacks. */
    missingPart: "Missing",
    missingPartHint:
      "The library ships this part and the agent does not have it. Select Update to put it back.",
    /** The removal of a part a plugin installed: where it can be put back. */
    partFromPluginNote: (plugin: string) =>
      `The ${plugin} plugin installed it; Update on the Plugins sub-page puts it back.`,
    /** The puzzle mark after a part's name: its accessible name and tooltip, saying what a press does. */
    partSource: (plugin: string) =>
      `Installed by plugin ${plugin}. Click to locate it on the Plugins sub-page.`,
    /** Each kind sub-page's list with no row. */
    skillsEmpty: "No skills on this agent yet.",
    hooksEmpty: "No hook packages on this agent yet.",
    workbenchesEmpty: "No workbenches on this agent yet.",
  },

  /** An agent's hook packages on its Plugins tab's Hooks sub-page (features/agents/agent-hooks.tsx): the rows, the enable switch, the import modal (chat import / zip upload) and the export. The hook-point chips carry the bare point name (`stop`, `user_prompt`) and need no string. */
  hooks: {
    /** The agents page's hook-count stat (hover title / accessible name). */
    hookCount: (n: number): string => (n === 1 ? "1 hook package" : `${n} hook packages`),
    exportHook: "Export",
    importHook: "Import hook",
    importChatTitle: "Recommended: import it by chatting with the agent",
    importChatWhy:
      "The agent reads the source in full, reviews every script and installs the package on this agent — more reliable than a bare upload.",
    importSourceLabel: "Hook source",
    importSourceHint:
      "A URL, a GitHub repository, a local path, a description, or another tool's hook config (such as the hooks block of a Claude Code settings.json)",
    importSourcePlaceholder:
      'https://…, /path/to/hooks, or "write a stop hook that runs after every task…"',
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<source>",
    importPromptLabel: "Prompt to send to the agent (preview)",
    /** Lead sentence for a URL / repo / path source; free text (a description, a pasted hooks config) is used verbatim as the lead instead. Composed with importPromptTail by buildHookImportPrompt (features/agents/hook-import.ts). */
    importPromptLead: (s: string): string => `Import ${s} as a hook package.`,
    importCopyPrompt: "Copy prompt",
    importOpenChat: "Open a new chat",
    importUploadTitle: "Upload a hook package zip",
    importUploadDesc:
      "hooks.json and the scripts at the zip root, or exactly one top-level directory containing them. An import takes effect at once: while this agent has hooks on, its scripts run on this machine at every hook point, so import only what you trust.",
    importUploadAction: "Choose zip file",
    importUploading: "Uploading…",
    importDoneToast: "Hook package installed",
    importOverwriteTitle: "Overwrite installed hook package",
    importOverwriteBody: (name: string): string =>
      `The hook package "${name}" is already installed. Overwriting replaces all of its files (local edits included) and cannot be undone. Continue?`,
    importOverwriteAction: "Overwrite",
    /** The fixed tail joined after the lead (features/agents/hook-import.ts): the review step, the package format, the script contract and the install target, named by Project and Agent id. */
    importPromptTail: (projectId: string, agentId: string): string =>
      [
        "Read the source in full first and review every script for malicious behavior (exfiltrating data, touching files outside its source, running unknown commands); continue only once it is safe.",
        'Then produce a PenguinHarness hook package: a hooks.json (name, description, description_zh, version in the YYYY.MM.DD.N format, and one command list per hook point — stop / pre_tool_use / user_prompt — each entry { "command": "<script path relative to the package>", "timeout": <seconds> }) plus plain Node .mjs scripts using builtin modules only. A hook point the package does not use may be left out or []; a user_prompt entry may add "trigger": "prompt" (every prompt the user submits, the default) or "host" (only when the host starts the package\'s flow by name).',
        'Script contract: stdin carries one JSON object — at the stop point { "hook": "stop", "session_id", "trace_path" } (trace_path is the Trace file the Session is writing, absent without a Trace); the pre_tool_use point adds tool_name, tool_call_id and arguments (the raw argument JSON string); the user_prompt point carries trace_path, scratchpad_dir and prompt (the user\'s message text). Empty stdout means no opinion; otherwise stdout is one JSON answer — stop: { "decision": "continue" | "stop", "input", "reason", "output", "subagent"? }, pre_tool_use: { "decision": "allow" | "deny", "reason", "output" }, user_prompt: { "context" }, which is sent right behind the user\'s message on every prompt. A non-zero exit, non-JSON stdout or a timeout is recorded as a failure and ignored.',
        `Install it into agent_state/hooks/<name>/ of agent "${agentId}" in Project "${projectId}" (the directory name is the package name and must match ^[A-Za-z0-9_-]+$), then tell me what it does and at which hook point it fires.`,
      ].join("\n"),
    uninstallConfirmTitle: (name: string): string => `Uninstall ${name}`,
    uninstallConfirmBody: (name: string, agent: string): string =>
      `Uninstall the ${name} hook package from ${agent}? All of its scripts (local edits included) will be deleted.`,
    uninstalledToast: (name: string, agent: string): string =>
      `Uninstalled the ${name} hook package from ${agent}`,
    /** The Agent-level switch card at the top of the tab (usePromptInjection); hooks have no prompt half. */
    injection: {
      enable: "Enable hooks",
      enableHint:
        "With it on, every Session this agent starts runs all installed hook packages at the loop's hook points. With it off, a new Session runs no hooks at all and the installed packages stay on disk. A Task already running keeps the setting it started with until its context is compacted.",
      savedToast: "Saved — takes effect from the next turn",
    },
  },

  pluginRegistry: {
    empty: "No plugins yet",
    specifierHint: "Package name, as a Project's plugin list names it",
    /** Shown above the list when a source answered with nothing, so a short list is not read as a complete one. */
    sourceUnavailable: (count: number): string =>
      count === 1
        ? "One plugin source could not be reached, so this list may be incomplete."
        : `${count} plugin sources could not be reached, so this list may be incomplete.`,
    /** Shown while the server is still reading a source: the list holds what has answered so far. */
    sourcePending: (count: number): string =>
      count === 1
        ? "One plugin source is still loading. Its plugins will appear here when it answers."
        : `${count} plugin sources are still loading. Their plugins will appear here when they answer.`,
    /** Shown while searching as sources are still loading: the empty result is not yet final. */
    searchWhileDownloading:
      "The plugin index is still downloading; results do not yet include plugins from sources that have not loaded. Try again shortly.",
    copySpecifier: "Copy specifier",
    installHint:
      "Install from the Plugins page: the row's Install button asks the current Project for it.",
    contents: "All contents",
    contentsHint:
      "Every content listed under this name. The Plugins page shows one row: the one an install takes.",
    contentVersion: "Version",
    contentIntegrity: "Integrity (first 16)",
    contentStored: "In this machine's store",
    contentLinked: "Linked by the current generation",
    contentNoIntegrity: "none",
    yes: "Yes",
  },

  skills: {
    quickInvoke: "Quick start",
    quickInvokeText: (name: string): string => `use the ${name} skill`,
    selectAll: "Select all",
    selectNone: "Select none",
    selectedCount: (n: number): string => `${n} selected`,
    manageInstall: "Manage installs",
    manageInstallTitle: (name: string): string => `Manage installs: ${name}`,
    install: "Install",
    installed: "Installed",
    uninstall: "Uninstall",
    skillCount: (n: number): string => (n === 1 ? "1 skill" : `${n} skills`),
    /** The plugin library's per-agent update button, and the confirm buttons of every update dialog. */
    updateAction: "Update",
    /** Toast after uninstalling one skill from an agent. */
    uninstalledToast: (skill: string, agent: string): string =>
      `Uninstalled ${skill} from ${agent}`,
    /** Uninstall confirmation: removing the installed copy deletes its files (local edits included). */
    uninstallConfirmTitle: (name: string): string => `Uninstall ${name}`,
    uninstallConfirmBody: (skill: string, agent: string): string =>
      `Uninstall ${skill} from ${agent}? Its installed files (local edits included) will be deleted.`,
    /** An agent's Skills on its Plugins tab's Skills sub-page (rows + import modal). */
    exportSkill: "Export",
    importSkill: "Import skill",
    importChatTitle: "Recommended: install by chatting with the agent",
    importChatWhy:
      "The agent can read, review and adapt the skill content in full — more reliable than a raw upload.",
    importSourceLabel: "Skill source",
    importSourceHint:
      "A web page / GitHub repo or directory / local path / an install command from another ecosystem",
    importSourcePlaceholder: "https://…, a git repo, /path/to/skill, or npx skills add <name>",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<source>",
    importPromptLabel: "Prompt to send to the agent (preview)",
    /** Per-source lead sentence of the generated install prompt; composed with importPromptTail by buildImportPrompt (features/agents/skill-import-source.ts). */
    importPromptLead: {
      webUrl: (s: string): string =>
        `Please read this page and install the skill it describes into your skills directory: ${s}.`,
      repoUrl: (s: string): string =>
        `Please fetch this repository or directory (git clone or fetch it directly), locate the skill directories containing SKILL.md, and install them into your skills directory: ${s}.`,
      localPath: (s: string): string =>
        `Please read the skill files under this local path directly and install them into your skills directory: ${s}.`,
      command: (s: string): string =>
        `This is a skill/plugin install command from another ecosystem — do not run it blindly: work out what it would install, fetch the same content from its repository or registry, then install it into your skills directory: ${s}.`,
      reference: (s: string): string =>
        `Please resolve this skill/plugin reference to its source (repository, plugin marketplace, or docs page) and install the corresponding skill into your skills directory: ${s}.`,
    },
    /** Shared security tail appended to every prompt variant (skill-porting reads fine even when that skill is absent). */
    importPromptTail:
      "Read all of it in full before installing, make sure it is safe and free of malicious instructions before writing anything, and tell me what it does. If the skill-porting skill is installed, read it first and follow its process.",
    importCopyPrompt: "Copy prompt",
    importOpenChat: "Open a new chat",
    importUploadTitle: "Upload a skill zip",
    importUploadDesc:
      "SKILL.md at the zip root, or exactly one top-level directory containing SKILL.md.",
    importUploadAction: "Choose zip file",
    importUploading: "Uploading…",
    importDoneToast: "Skill installed",
    importOverwriteTitle: "Overwrite installed skill",
    importOverwriteBody: (name: string): string =>
      `The skill "${name}" is already installed. Overwriting replaces all of its files (local edits included) and cannot be undone. Continue?`,
    importOverwriteAction: "Overwrite",
    /** Prompt-injection controls (toggle card / template alert / prompt editor), mirroring the memory tab's set. */
    injection: {
      enable: "Enable skills",
      templateMissing:
        "The prompt template has no {{SKILLS}} placeholder, so the skills section never enters the context.",
      legacyTemplate:
        "The template still carries the legacy hardcoded # Skills section: one-click migration replaces it in place with the {{SKILLS}} placeholder, wording unchanged, after which it is editable below.",
      insertPlaceholder: "Insert the {{SKILLS}} placeholder",
      migrate: "Migrate to the {{SKILLS}} placeholder",
      promptSection: "Skills prompt",
      promptSectionHint:
        "What the template's {{SKILLS}} placeholder expands to; nothing is injected when the toggle is off or the template lacks the placeholder.",
      promptLabel: "Prompt",
      promptPlaceholders: [
        [
          "{{SKILL_METADATA}}",
          'Installed skills\' metadata lines (one "- name — description" line per skill; empty when none)',
        ],
      ] as ReadonlyArray<readonly [string, string]>,
    },
  },

  chat: {
    workspacePanel: "Files",
    memoryViewTitle: "Memory",
    openAgents: "Agents panel",
    newSessionMenu: "New chat",
    chooseAgent: "Choose agent",
    chooseModel: "Choose model",
    thinkingLevel: "Thinking level",
    /** Tier names for the thinking-level controls: the wire value itself, so the label names the value actually sent (per maintainer request). `none` exists purely to display a stored legacy value — it is never offered as a choice (many models cannot disable thinking). */
    thinkingLevelNames: {
      none: "none",
      low: "low",
      medium: "medium",
      high: "high",
      xhigh: "xhigh",
      max: "max",
    } satisfies Record<ThinkingLevelName, string>,
    /** English has no trigger/menu split to make: the name above already IS the wire value, so a menu row annotating it would only repeat itself. Taking just the name (the second parameter is dropped) is how this locale says "same text on every surface". */
    thinkingLevelMenuName: (name: string): string => name,
    thinkingSwitchTitle: "Switch thinking level",
    thinkingSwitchBody: (to: string): string =>
      `Switch the thinking level to "${to}"? Switching mid-conversation lowers the prompt-cache hit rate and raises cost; compacting the context first is cheaper.`,
    thinkingSwitchBusyHint: "This conversation is still working — compaction has to wait for it.",
    thinkingSwitchCompactFirst: "Compact, then switch",
    thinkingSwitchConfirm: "Switch anyway",
    thinkingSwitchCompacting: "Compacting the context — the thinking level switches when it ends.",
    thinkingSwitchApplied: (to: string): string =>
      `Context compacted; thinking level switched to "${to}".`,
    thinkingSwitchCompactFailed:
      "The compaction did not finish; the thinking level was switched anyway.",
    modelSwitchInSessionTitle: "Switch model",
    modelSwitchInSessionConfirm: "Compact and switch",
    /** Confirm label when the transcript is empty: nothing to compact, so it only switches. */
    modelSwitchInSessionDirectConfirm: "Switch",
    modelSwitchInSessionBody: (from: string, to: string): string =>
      `The context is compacted on the current model "${from}" first, and this conversation then continues on "${to}". If the compaction fails, "${to}" gets this conversation's Trace file path instead.`,
    modelSwitchInSessionHandoverBody: (from: string, to: string): string =>
      `"${from}" is unavailable right now, so nothing is summarized: "${to}" gets this conversation's Trace file path and reads the earlier history from it when it needs to.`,
    modelSwitchInSessionDirectBody: (to: string): string =>
      `This conversation has no context yet, so it switches to "${to}" right away.`,
    modelSwitchInSessionCompactedBody: (to: string): string =>
      `The context was compacted or switched a moment ago and nothing has been said since, so nothing is compacted again: this conversation continues on "${to}" from there.`,
    modelSwitchInSessionStarted: (from: string, to: string): string =>
      `Compacting the context on "${from}" — the conversation moves to "${to}" when it finishes.`,
    modelSwitchInSessionSwitching: (to: string): string => `Switching to "${to}".`,
    modelSwitchInSessionApplied: (to: string): string => `Switched to "${to}".`,
    workspaceHere: "here",
    /** Why a listed machine cannot be picked — shown ON its row, where the question is asked. */
    workspaceMachineWhy: {
      "no-identity": "not identified",
    },
    workspaceAuto: "Temporary workspace",
    /** The finder's no-folder button; `workspaceTempRule` is its tooltip while the folder it would get is unknown. */
    workspaceClear: "Start in a temporary workspace",
    workspaceTempRule: "A new empty folder inside the agent's workspaces/ folder",
    workspaceDirInvalid: "Directory does not exist or is inaccessible; reverted",
    /** The Workspace finder: the modal the Workspace pickers open (workspace-finder.tsx). */
    finder: {
      choose: "Choose",
      back: "Back",
      forward: "Forward",
      up: "Up",
      refresh: "Refresh",
      address: "Path",
      addressPlaceholder: "An absolute path, or one starting with ~",
      editPath: "Edit path",
      filter: "Filter",
      showSidebar: "Show sidebar",
      hideSidebar: "Hide sidebar",
      quickAccess: "Quick access",
      thisPc: "This PC",
      locations: "Locations",
      drives: {
        drive: "Local Disk",
        removable: "USB Drive",
        network: "Network Drive",
        optical: "CD Drive",
      },
      fileSystem: "File System",
      switchLocation: "Switch location",
      recent: "Recent",
      machines: "Machines",
      places: {
        desktop: "Desktop",
        documents: "Documents",
        downloads: "Downloads",
        pictures: "Pictures",
      },
      documentsMac: "Documents",
      addToQuickAccess: "Add to Quick access",
      removeFromQuickAccess: "Remove from Quick access",
      addCurrentToQuickAccess: "Add the current folder to Quick access",
      removeNamed: (name: string): string => `Remove ${name} from Quick access`,
      open: "Open",
      openFolder: (name: string): string => `Open ${name}`,
      chooseThis: "Choose this folder",
      chooseCurrent: "Choose the current folder",
      copyPath: "Copy path",
      /** Accessible name of the breadcrumb trail. */
      path: "Current path",
      columnName: "Name",
      columnModified: "Date modified",
      /** Tooltip on a file row: files are listed for context but cannot be picked. */
      fileNotSelectable: "Only folders can be chosen",
      /** The new-folder row's field: what an empty field asks for. */
      newFolderPlaceholder: "Type a name, then press Enter",
      /** Accessible name of the × that closes the new-folder row. */
      newFolderCancel: "Cancel new folder",
      /** Under the new-folder field: a character this machine does not allow in a name. */
      newFolderInvalid: (chars: string): string => `A name can't contain ${chars}`,
      newFolderHidden:
        "A name starting with “.” makes a hidden folder, which this list doesn't show. Choose another name.",
      newFolderExists: (name: string): string => `Something named “${name}” is already here`,
      /** Windows drops a trailing dot or space, so the folder made would not be the one named. */
      newFolderTrailing: "A name can't end with a space or “.”",
      newFolderReserved: (name: string): string => `“${name}” is a name Windows reserves`,
      /** Made, but the listing read back does not show it under that name. */
      newFolderNotListed: (name: string): string =>
        `“${name}” was made, but this list doesn't show it`,
      empty: "This folder is empty",
      noMatch: (q: string): string => `Nothing here has "${q}" in its name`,
      deniedTitle: "Can't read this folder",
      denied: "The account running the server is not allowed to read this folder.",
      /**
       * macOS privacy protection refused the folder and this page cannot ask for it (a browser
       * tab, or another machine's listing): the process that reads it has to be allowed.
       */
      deniedMacServer:
        "macOS is blocking access to this folder. The process running the server has to be allowed: a server started from a terminal belongs to that terminal, so allow the terminal in System Settings → Privacy & Security → Files and Folders (or give it Full Disk Access), then retry.",
      /** The desktop app can ask: before it has (see allowAccess). */
      deniedMacAsk:
        "macOS is blocking access to this folder. Use “Allow access” to ask macOS for it, and allow it when macOS asks.",
      /** Asked, and the folder is still refused: a packaged app. */
      deniedMacRefused:
        "macOS did not allow it. If PenguinHarness is not listed under Files and Folders, add it under Full Disk Access with +, then retry.",
      /** Asked, and the folder is still refused: a development instance, whose reads macOS charges to its terminal. */
      deniedMacRefusedDev:
        "This is an unpackaged development instance: macOS counts its file access against the terminal that started it. Allow that terminal under Files and Folders (or give it Full Disk Access), then retry.",
      /** Has the desktop app read the folder in its own name, which is what makes macOS ask. */
      allowAccess: "Allow access",
      /** The same button while the app's read waits for the user to answer macOS. */
      allowAccessWaiting: "Waiting for macOS…",
      /** Opens System Settings at the Privacy & Security pane the box names. */
      openSystemSettings: "Open System Settings",
      loadFailed: "Can't open this folder",
    },
    /** Sidebar conversation-list grouping toggle (workspace is the default) + workspace groups. */
    groupByWorkspace: "Group by workspace",
    groupByAgent: "Group by agent",
    groupByTime: "Group by time",
    /** Time-mode bucket names (last day / last month / older), by last activity. */
    timeGroups: {
      day: "Past day",
      month: "Past month",
      earlier: "Earlier",
    },
    /** Session-list section header controls: search / list settings / mode-dependent create (the created object follows the grouping mode). */
    searchSessions: "Search chats",
    searchSessionsPlaceholder: "Search chats…",
    searchClear: "Clear search",
    /** Zero hits: the filter only sees already-loaded conversations, so the copy says so rather than claiming none exist. */
    searchNoMatches: "No matches among loaded chats",
    listSettings: "List options",
    groupModeSection: "Group by",
    sortModeSection: "Sort by",
    sortManual: "Manual order",
    sortRecent: "Most recent",
    newWorkspaceEntity: "New workspace",
    /** A Workspace group's overflow (… right of the header "+"): every single-directory group can browse its files, be renamed, and be deleted (its active conversations archived). */
    workspaceMenu: "Workspace options",
    renameWorkspace: "Rename workspace",
    renameWorkspaceLabel: "Name",
    renameWorkspaceHint: "Leave empty to use the folder name",
    deleteWorkspace: "Delete workspace",
    /** A Workspace group's "more" menu: the dock's Files panel on that directory. */
    browseWorkspaceFiles: "Browse files",
    deleteWorkspaceConfirm: (name: string, count: number) =>
      count > 0
        ? `Delete workspace "${name}"? Its ${count === 1 ? "1 chat" : `${count} chats`} will be archived; files on disk are not touched. Unarchive any of them under Archived chats and the workspace comes back.`
        : `Delete workspace "${name}"? It leaves the sidebar; files on disk are not touched.`,
    deleteWorkspaceArchived: (count: number) =>
      `Archived ${count === 1 ? "1 chat" : `${count} chats`}. Unarchive them under Archived chats.`,
    deleteWorkspaceMachineOutdated: (machine: string) =>
      `PenguinHarness on ${machine} is too old to delete a workspace. Update it on the Machines page first.`,
    tempWorkspaces: "Temporary workspaces",
    onMachine: (name: string, machine: string) => `${name} [SSH: ${machine}]`,
    machineTag: (machine: string) => `[SSH: ${machine}]`,
    newSessionInWorkspace: "New chat in this workspace",
    draftSubtitle: "The most comprehensive agent self-evolution platform",
    start: {
      metrics: {
        agents: "Agents",
        toolkits: "RSI algorithms",
        benchmarks: "Benchmarks",
      },
      examplesTitle: "Examples and shortcuts",
    },
    /** Folder names for the start page's collapsible examples (bookmark-style: exactly one open at a time). */
    exampleFolders: {
      apps: "Build an AI app from one sentence",
      webapps: "Web pages and mini games",
      evolve: "Evaluate and optimize agents",
      schedules: "Scheduled tasks",
    },
    /** Second tooltip line on an example row: the click fills the composer, it does not send. */
    exampleFillHint: "Click to fill the composer — edit it if you like, then send",
    shortcuts: {
      folder: "My shortcuts",
      new: "New shortcut",
      newFromComposer: "Starts from whatever is in the composer",
      createTitle: "New shortcut",
      editTitle: "Edit shortcut",
      titleLabel: "Name",
      titleHint: (max: number) => `At most ${max} characters`,
      promptLabel: "Prompt",
      promptHint: (max: number) => `At most ${max} characters`,
      promptInfo:
        "Clicking this shortcut puts the text into the composer verbatim and sends nothing; Skills stay a separate pick in the composer.",
      titleTooLong: (max: number) => `The name may be at most ${max} characters`,
      promptTooLong: (max: number) => `The prompt may be at most ${max} characters`,
      deleteTitle: "Delete shortcut",
      deleteConfirm: (title: string) =>
        `Delete "${title}"? The shortcut disappears from every device you use.`,
    },
    exampleTasks: {
      game: {
        label: "Penguin ski safari mini game",
        desc: "A Ski Safari-style 2D game: a penguin on skis rides steep slopes downhill, flips in the air off the crests for points and gets back up after a crash",
        prompt:
          "Build a 2D game like Ski Safari: a cute Antarctic penguin on bold, clearly visible skis " +
          "heads down a mountain. The terrain trends downhill, with steep slopes and rolling crests; the " +
          "penguin speeds up going down, and cresting a hill launches it into the air. Hold Space in the " +
          "air to flip; landing upright scores, more flips score more. A crash never ends the run: the " +
          "penguin gets back up and skis on, minus some speed. Make it fun: start easy, vary the terrain, " +
          "ramp the speed up smoothly. A 2D cartoon side-scroller, pure frontend in a single HTML file, " +
          "styled per the web-design skill. " +
          "When done, test it in a browser once and tell me how to open it and how to play.",
      },
      gamecenter: {
        label: "A mini-game center built by multiple agents",
        desc: "Ten pure-frontend games with no repeated mechanics, built in parallel behind one index page",
        prompt: `Build a web mini-game center with multiple agents working in parallel: 10 pure-frontend games with no two sharing the same mechanic, plus an index page.

## How to split the work
- First plan the 10 games (say snake, 2048, tetris, breakout, minesweeper, memory match, sokoban, space shooter, platform jumper, rhythm tap), confirm no two mechanics repeat, and fix a shared directory layout, palette and interaction spec.
- Then hand the 10 games to several subagents to implement in parallel — each subagent owns exactly one game, follows the agreed spec, and never edits another's files.

## Each game
- Its own \`games/<slug>/index.html\`: pure frontend, a single file that runs straight from file://, with no backend and no CDN assets.
- Start / restart, live score or timer, a lose-or-clear summary, both keyboard and touch controls, and the rules written on the page.
- A way back to the index page.

## Index page
- \`index.html\` at the root: a card grid listing all 10 games (name + one-line mechanic + controls), each card opening its game.
- One design language shared with every game, following the web-design skill.

## Wrap-up
- Review as a whole: the 10 mechanics really are distinct, the styling is consistent, and every index link resolves.
- Self-test each game in a browser — it starts, it ends, it restarts — then tell me how to open it.`,
      },
      lol: {
        label: "League of Legends music player",
        desc: "Worlds anthems on the SoundCloud Widget API — a single file that opens from file://",
        prompt: `Build a League of Legends Worlds anthem player with the SoundCloud Widget API (see https://developers.soundcloud.com/docs/api/html5-widget): a single index.html that works when opened from file://.

## Technical constraints
- Use the SC.Widget JS API (widget.load / widget.toggle / widget.setVolume / widget.seekTo), loading https://w.soundcloud.com/player/api.js
- The iframe must stay visible (180px tall), with visual=true color=f0b90b single_active=true
- Include ONLY these 8 tracks confirmed playable (oEmbed-verified); do not add tracks that are not oEmbed-verified:
  - Warriors (S4) — soundcloud.com/leagueoflegends/warriors
  - Worlds Collide (S5) — soundcloud.com/leagueoflegends/worlds-collide
  - Legends Never Die (S7) — soundcloud.com/leagueoflegends/legends-never-die
  - Phoenix (S9) — soundcloud.com/leagueoflegends/phoenix
  - Burn It All Down (S11) — soundcloud.com/leagueoflegends/burn-it-all-down
  - GODS (S13) — soundcloud.com/leagueoflegends/gods
  - Heavy Is The Crown (S14) — soundcloud.com/linkinpark/heavy-is-the-crown
  - Sacrifice (S15) — soundcloud.com/leagueoflegends/sacrifice

## Layout
- Left 260px sticky sidebar: the track list (S4/S5/… badge + emoji + title + year); clicking highlights with a gold border and switches tracks via SC.Widget.load() with auto_play
- Right main area: hero title + a desktop clock (80px monospace gold HH:MM:SS, refreshed every second, blinking colons) + a mood tag
- Player card: the SoundCloud iframe + a custom control bar (⏮ ▶/⏸ ⏭ + track info + a volume slider; clicking the speaker icon toggles mute)
- Mood-wave section: 15 gold animated bars, re-randomized on every track switch
- Keyboard shortcuts: Space play/pause, ← → previous/next, ↑ ↓ volume

## Design
Penguin visual style (see the web-design skill), dark by default. On phones the sidebar becomes a horizontally scrolling top bar.

When done, open index.html in a browser and self-test once.`,
      },
      rhythmRunner: {
        label: "Penguin rhythm runner mini game",
        desc: "A Muse Dash-style rhythm runner: high notes send the penguin flying, low notes put it on a sled along the ground",
        prompt:
          "Build a Muse Dash-style rhythm runner: a penguin runs forward on its own, and notes, " +
          "drawn as music-note icons, fly in on a high and a low lane locked to the beat for me " +
          "to hit. Catching a high note makes the penguin spread its wings and fly; catching a " +
          "low note drops it onto a sled gliding along the ground. Show Perfect / Great / Miss " +
          "for each hit and score combos. Keep it easy: sparse notes, generous timing, and a " +
          "missed note never ends the run. Instrumental music is a good fit. Pure front end, one " +
          "file, playable straight from file://.",
      },
      ragDocsExpert: {
        label: "A RAG docs expert from one sentence",
        desc: "Create a docs expert with its own workbench to search, ask questions and inspect sources",
        prompt:
          "Use PenguinHarness Plugins to create a Claude Code docs expert agent with its own Agent Workbench tab: " +
          "collect https://github.com/ericbuess/claude-code-docs and provide RAG answers citing its sources. " +
          "When ready, tell me how to open the agent, start a new conversation and use its workbench.",
      },
      investmentCopilot: {
        label: "An investment analyst from one sentence",
        desc: "Create an investment agent with its own workbench for quotes, company lookup and market questions",
        prompt:
          "Use PenguinHarness Plugins to create an investment analyst agent with its own Agent Workbench tab: " +
          "refresh quotes every 5 minutes, list stocks trending strongest and compare sectors, explaining market factors " +
          "such as policy, industry news and earnings with sources and timestamps. Support company name lookup and " +
          "follow-up questions; say when a company is not listed or cannot be found. Analysis, not investment advice. " +
          "When ready, tell me how to open the agent, start a new conversation and use its workbench.",
      },
      legalDesk: {
        label: "A legal agent app from one sentence",
        desc: "Create a legal agent with its own workbench for contract uploads, review status and report downloads",
        prompt:
          "Use PenguinHarness Plugins to create a legal agent with its own Agent Workbench tab: " +
          "upload contracts or agreements for background review, identifying risky clauses, reasons and suggested revisions. " +
          "The workbench shows only uploads, file processing status and report downloads, and follows light and dark themes. " +
          "When ready, tell me how to open the agent, start a new conversation and use its workbench.",
      },
      agentBenchmarkBuild: {
        label: "Build a decision agent and its benchmark",
        desc: "Create a general decision Agent and test it on football, after-sales, and investment tasks",
        prompt: `Use \`agent-initialization\` followed by \`benchmark-design\` to create a decision Agent and produce a frozen Benchmark with a Formal Baseline.

Agent:
- id: \`${EVOLUTION_DEMO.agentId}\`
- capability: make stable, explainable finite choices when public information is incomplete or conflicting
- installed_skills: \`[]\`

Benchmark:
- id: \`${EVOLUTION_DEMO.benchmarkId}\`
- capability: form and transfer a stable finite-choice decision process from public rules, historical examples, and current facts
- desired_baseline_score: \`<75\`
- pilot_iteration_limit: \`5\`

Scenarios:
1. Make football betting decisions from historical matches and current information.
2. Choose after-sales actions from policy and ticket facts.
3. Choose investment actions from a strategy, historical markets, and current indicators.`,
      },
      agentOptimization: {
        label: "Optimize the decision agent",
        desc: "Improve an Agent from existing evaluation results and verify that the new version is better",
        prompt: `Use \`agent-optimization\` to optimize a decision Agent against its frozen Benchmark.

- test_agent_id: \`${EVOLUTION_DEMO.agentId}\`
- benchmark_id: \`${EVOLUTION_DEMO.benchmarkId}\`
- capability_direction: improve stability under incomplete information, conflicting rules, and finite choices
- runs: \`3\`
- desired_score: \`>=95\`
- candidate_round_limit: \`5\``,
      },
      benchmarkImport: {
        label: "Import GDPEVO Essential-Service Ticket Resolution",
        desc: "Import GDPEVO Essential-Service Ticket Resolution's train and test sets: optimize an agent on the train tasks, then check the gain on test tasks it has not seen",
        prompt:
          "Use the `benchmark-design` Skill to import the GDPEVO Essential-Service Ticket Resolution benchmark: " +
          "https://github.com/Prism-Shadow/penguin-harness-benchmark/tree/main/packages/penguinharness-benchmark-gdpevo-essential-service-ticket-resolution-train, " +
          "together with its paired test set. If this Project already has them, just tell me " +
          "and leave them as they are.",
      },
      dailyPlan: {
        label: "A 9am daily planning check-in",
        desc: "09:00 every day: talk through the day's plan in this same chat, and review yesterday's progress",
        prompt:
          "Set up a scheduled task: every day at 9am, in this same conversation, plan today's work " +
          "with me. Read back over the conversation first and say what yesterday's plan got done and " +
          "where it stuck, then offer an ordered shortlist for today with a line of reasoning each, " +
          "and write up what I confirm as a checklist.",
      },
      githubDigest: {
        label: "Daily GitHub project digest",
        desc: "A daily pass over one repo's issues, PRs and CI, ending in prioritized recommendations",
        prompt:
          "Set up a scheduled task: every morning, use gh to digest one GitHub repo's issues, PRs " +
          "and CI — surface what has stalled, what is waiting on review and what is failing — and " +
          "end with recommendations ranked by priority, each saying why it sits where it does.",
      },
      memoryReview: {
        label: "Friday memory review",
        desc: "Friday evening: go through what is worth remembering from the week and write it into Memory",
        prompt:
          "Set up a scheduled task: every Friday evening, in this same conversation, go through " +
          "what is worth remembering from the week with me. Check the existing memory index first so " +
          "nothing is duplicated, then take it item by item — what to record, what to revise — and " +
          "write what I confirm into Memory.",
      },
    },
    sessionList: "Sessions",
    sessionListByMode: { workspace: "Workspaces", agent: "Agents", time: "Recent" },
    defaultSessionTitle: "New chat",
    agent: "Agent",
    model: "Model",
    workspace: "Workspace",
    approvalMode: "Approval mode",
    /** The composer's permission button: one colored shield for the level, a menu of Fs / Network / More. */
    permission: {
      label: "Permissions",
      levels: {
        all: "Full access",
        partial: "Partial",
        "read-only": "Read only",
        off: "Off",
      } as Record<string, string>,
      fs: "Filesystem",
      fsModes: {
        "read-only": "Read only",
        "workspace-write": "Workspace write",
        "danger-full-access": "Full access",
      } as Record<string, string>,
      network: "Network",
      networkModes: {
        open: "Full access",
        local: "Local network (localhost only)",
        none: "No network",
      } as Record<string, string>,
      unsupported: "Not supported",
      localUnsupported: "No sandbox backend on this machine can limit the network to localhost",
      /** The short note beside a level nothing can enforce because no backend is installed. */
      notInstalled: "Not installed",
      noBackend:
        "No sandbox backend is installed on this server, so commands cannot be confined. An administrator can enable this platform's backend on the Plugins page (More…).",
      /** `backends`: the backends in use, as the server names them (absent from an older server). */
      noNetworkUnsupported: (backends?: string) =>
        `The sandbox on this machine confines files only${backends !== undefined ? ` (${backends} does not isolate the network)` : ""}, so it cannot cut the network off`,
      maskUnsupported: (backends?: string) =>
        `This session hides masked paths from its commands, and no sandbox backend on this machine can${backends !== undefined ? ` (${backends} cannot mask paths)` : ""}, so every command would be refused. An administrator can clear the masked paths on the Sandbox card (More…).`,
      /** The short note beside a level whose enabled backend failed its check. */
      notAvailable: "Unavailable",
      /** The short note beside a preset wider than the server's sandbox settings, for a non-admin. */
      adminOnly: "Admin only",
      aboveCeiling:
        "Exceeds this server's sandbox ceiling: only an administrator can give a Session this much access.",
      backendUnavailable: (name: string, reason: string) =>
        `The sandbox backend ${name} is enabled but not in use: ${reason}. An administrator can fix this on the Sandbox card (More…).`,
      more: "More…",
      approval: "Approval",
      /** The button's name for a level no preset matches (set from the full settings, or by an older client). */
      custom: "Custom",
      /** The menu's top line when the Session's policy holds what no preset shows. */
      advancedActive: "Advanced settings in effect",
      advancedHint:
        "This Session also has masked paths or a read-only temp directory, set from the Sandbox card; picking a preset keeps them.",
      /** A preset's hover text: what it blocks, what it allows, and whether this machine can enforce it. */
      blocks: "Blocks",
      allows: "Allows",
      nothing: "nothing",
      enforceable: "This machine can enforce it.",
      needsNoBackend: "Needs no sandbox backend.",
      effects: {
        "write-outside-workspace": "writing outside the workspace",
        "write-anywhere": "writing any file",
        network: "all network access",
        "network-beyond-localhost": "network beyond localhost",
        "unasked-calls": "tool calls without asking (each one asks first)",
        "unasked-writes": "writes without asking (a call that may write asks first)",
        "every-call": "every tool call (all denied)",
        "files-everywhere": "reading and writing any file",
        "files-in-workspace": "writing inside the workspace",
        "read-files": "reading files",
        "network-open": "the full network",
        localhost: "this machine's localhost",
        "calls-unasked": "every tool call, unasked",
        "reads-unasked": "read-only calls, unasked",
      } as Record<string, string>,
    },
    approvalModeNames: {
      "allow-all": "Approve everything",
      "deny-all": "Deny everything",
      "read-only": "Approve read-only",
      "always-ask": "Ask every time",
    } as Record<string, string>,
    approvalModes: {
      "allow-all": "Approve everything (allow-all)",
      "deny-all": "Deny everything (deny-all)",
      "read-only": "Approve read-only (read-only)",
      "always-ask": "Ask every time (always-ask)",
    } as Record<string, string>,
    statusRunning: "Running",
    statusCompacting: "Compacting",
    /** The session's own run state when nothing is happening — the command palette's session completion shows it beside the title. */
    statusIdle: "Idle",
    /** Settled Session that finished since the user last opened it (the unread dot; a Session already read shows no glyph, so it needs no label). */
    statusCompletedUnread: "Done, unread",
    /** The background-task mark on a session row and the chat header's count: background processes plus background subagents still running. */
    backgroundTasks: (n: number) => (n === 1 ? "1 background task" : `${n} background tasks`),
    /** The session row's alarm clock: at least one enabled scheduled task is bound to this conversation (a paused one draws no mark). */
    sessionScheduled: "Has a scheduled task still to fire",
    /** The tool row's marker for the ONE call whose work went to the background — launched with `run_in_background`, or moved there by the user — rather than for a count. Bracketed, like the row's other outcome markers. */
    backgroundCall: "[Background]",
    /** The tool row's inline text action, shown while the call is executing (also its accessible name). */
    sendToBackground: "Send to background",
    /** Its tooltip: what the click does to the call and to the conversation. */
    sendToBackgroundHint:
      "Send this call to the background; the conversation carries on, and its completion arrives as a background notice.",
    pendingApprovals: (n: number) => `${n} pending approval${n > 1 ? "s" : ""}`,
    jumpToLatest: "Jump to latest",
    /** Top-of-stream affordance while the previous history window is being fetched (scroll-up backfill). */
    loadingEarlier: "Loading earlier messages…",
    /** Top-of-stream notice after a backfill failure, the error in parentheses; its Retry fetches the previous window again. */
    loadEarlierFailed: (error: string) =>
      `[Load failed]: could not load earlier messages (${error})`,
    /** Top-of-stream marker once the loaded history reaches the very beginning (shown only after a backfill happened). */
    historyBeginning: "Beginning of conversation",
    /** Conversation minimap (tick rail over the stream's left gutter): rail aria-label. */
    outlineTitle: "Outline",
    /** Tick accessible name: turn number + the question (or the no-text placeholder). */
    outlineTickLabel: (n: number, question: string) => `Turn ${n}: ${question}`,
    /** Entry label when the prompt had no text body (image / attachment-only message). */
    outlineNoText: "(image or attachment)",
    /** Answer-preview placeholder while the latest turn is still running with no reply text yet. */
    outlineAnswering: "Answering…",
    inputPlaceholder: "Type a message. Enter to send, Shift+Enter for newline, paste images",
    inputPlaceholderShort: "Type a message…",
    /** Placeholder while a Task is running (mid-run steering): the message is delivered between turns with the next request. */
    steerPlaceholder: "Message the running agent — delivered with the next turn",
    steerPlaceholderShort: "Message the running agent…",
    steerSend: "Send to the running agent",
    /** Queued hint shown after a successful steer, until the steering message appears in the stream. */
    steerQueuedIndicator: "Steering queued — delivered with the next turn",
    /** Same hint, with the queued message's content (from the server's undelivered-steering mirror; survives reloads). */
    steerQueuedItem: (content: string) =>
      `Steering queued — delivered with the next turn: ${content}`,
    /** Label of the [user_steering] chip (a mid-run user message delivered between turns). */
    userSteering: "User steering",
    /** Mid-run send-mode setting: steer (delivered mid-run), follow-up (queued until the run ends) or interrupt (stop, then send). */
    steerModeLabel: "Mid-run send mode",
    steerModeSteer: "Steer",
    steerModeSteerHint: "Steer now: delivered to the running agent with the next turn",
    steerModeFollowUp: "Queue",
    steerModeFollowUpHint:
      "Queue a follow-up: sent automatically as a new message when this run finishes",
    steerModeInterrupt: "Interrupt",
    steerModeInterruptHint:
      "Interrupt this run: stop it and send the message right after the turn it cut",
    interruptPlaceholder: "Interrupt and send — the message follows the turn it cuts",
    interruptPlaceholderShort: "Interrupt and send…",
    interruptSend: "Interrupt and send",
    /** The interrupting message's hint line while the run it stopped winds down. */
    interruptQueuedItem: (content: string) => `Interrupting — sent next: ${content}`,
    /** The text link on a queued steering / follow-up line that sends it now. */
    interruptQueued: "Interrupt",
    /** Its tooltip. */
    interruptQueuedTitle: "Stop this run and send this message now",
    /** Toast when the Interrupt link finds its message already sent. */
    interruptAlreadySent: "That message already went out; there is nothing to interrupt.",
    followUpPlaceholder: "Queue as the next message — sent automatically when this run finishes",
    followUpPlaceholderShort: "Queue as the next message…",
    followUpSend: "Queue as the next message",
    /** Server-side queued follow-up count (auto-sent once the current run finishes). */
    followUpQueuedChip: (n: number) =>
      `${n} follow-up ${n === 1 ? "message" : "messages"} queued — sent when this run finishes`,
    /** One queued follow-up's hint line, with its content (per-entry variant of followUpQueuedChip). */
    followUpQueuedItem: (content: string) =>
      `Follow-up queued — sent when this run finishes: ${content}`,
    /** Accessible name of the recall control on a queued steering / follow-up line — it is icon-only (a curved-back arrow), so this is what names it for screen readers (#287). */
    recallQueued: "Recall",
    /** Its tooltip: what the icon does, spelled out. */
    recallQueuedTitle: "Recall to the input box to edit and resend",
    send: "Send",
    stop: "Stop",
    compact: "Compact context",
    approve: "Allow",
    deny: "Deny",
    approvalPolicyReason: (rule: string) => `Confirmation required by command-policy rule ${rule}`,
    approvalPolicyReasonHint:
      "This rule of the Project's command policy asks a person every time, whatever the approval mode. Change it on the security page of the Project settings.",
    decisionAllow: "Approved",
    decisionDeny: "Denied",
    decisionManual: "manual",
    decisionAuto: "auto",
    decisionPolicy: "policy",
    thinking: "Thinking",
    subagent: "Subagent",
    subagentRunning: "Running",
    /**
     * Abort banner (user interruptions, and the turn cap). The cause localizes from
     * `errorCode`; `errorMessage` (raw, untranslatable) rides verbatim. The turn cap's line is
     * localized whole (its message only restates the cap in English). A legacy Trace without a
     * code renders its English `reason` prose as-is.
     */
    aborted: (item?: { errorCode?: string; errorMessage?: string; reason?: string }) => {
      if (item?.errorCode === "max_turns") return "[Stopped]: reached the maximum turns per task";
      const cause =
        item?.errorCode === "user_abort"
          ? "aborted by user"
          : item?.errorCode === "backoff_interrupted"
            ? "aborted during reconnect backoff"
            : item?.errorCode === "compaction_interrupted"
              ? "aborted during compaction"
              : (item?.errorCode ?? item?.reason ?? "");
      const text = cause ? `${cause}${item?.errorMessage ? `: ${item.errorMessage}` : ""}` : "";
      return `[Aborted]${text ? `: ${text}` : ""}`;
    },
    requestRetry: {
      waiting: (seconds: number, n: number, m: number) => `attempt ${n}/${m} in ${seconds} s`,
      sending: (n: number, m: number) => `sending attempt ${n}/${m}`,
      sent: (n: number, m: number) => `attempt ${n}/${m} sent`,
      retrying: (sentence: string, why: string) => `[Retrying]: ${sentence} (${why})`,
      retried: (sentence: string, why: string) => `[Retried]: ${sentence} (${why})`,
      failed: (attempts: number, why: string) =>
        attempts > 2
          ? `[Failed]: all ${attempts} requests failed (${why})`
          : attempts === 2
            ? `[Failed]: both requests failed (${why})`
            : `[Failed]: ${why}`,
      why: (cause: string, status: number | null) =>
        status === null ? cause : `${cause}, HTTP ${status}`,
      cause: (kind: string | undefined): string | null =>
        kind === "timeout"
          ? "connection timed out"
          : kind === "malformed"
            ? "response incomplete or unparseable"
            : kind === "network"
              ? "network or service temporarily unavailable"
              : kind === "rate_limited"
                ? "rate limited, or the quota is used up"
                : kind === "auth"
                  ? "credentials rejected"
                  : kind === "rejected"
                    ? "the provider rejected the request"
                    : kind === "image_rejected"
                      ? "the provider rejected an image in this turn's input; it was replaced with a note"
                      : kind === "output_truncated"
                        ? "the model's output was cut off at the output limit"
                        : kind === "unsupported"
                          ? "the model does not support this request"
                          : kind === "invalid_input"
                            ? "the input could not be built into a request"
                            : kind === "failed"
                              ? "the provider returned an error"
                              : kind === "denied"
                                ? "the provider will not serve this account or model (balance, permission, or no such model)"
                                : null,
      unknownCause: "cause unknown",
      retryNow: "Retry now",
      stop: "Stop retrying",
    },
    /** Run-ending LLM failure line (request_end status fatal): why in short when it is known; the provider's own words are in the failure details. */
    llmError: (why: string | null) =>
      `[Error]: the model request failed${why === null ? "" : ` (${why})`}`,
    failureReport: {
      open: "Details",
      title: "Request failure details",
      lead: "Most of these failures come from the model provider or the network. If you think PenguinHarness is at fault, filing an issue on GitHub helps improve this open-source project.",
      check:
        "Key-shaped strings are taken out of the report; still check it for anything private before you send it.",
    },
    /** "Retry" on the line a run ended on (the error banner, a reconnect line that gave up, or the stop marker): sends the unfinished turn's input again, with no new message. */
    retryRun: "Retry",
    /** Toast when Retry finds nothing held: the unfinished turn's input already went out with a later message. */
    retryNothing: "Nothing to retry: that turn's input has already been sent.",
    imageAlt: "Image uploaded by user",
    /** The hint on a sent image that did not load (its file was removed, or its machine is out of reach). */
    imageUnavailable: "This image could not be loaded",
    toolImageAlt: "Image from tool output",
    imagesAsPathHint:
      "This model cannot view images directly: on send, images are saved to the session scratchpad and passed as file paths (viewed via read_file)",
    infoPanel: "Session info",
    sessionStats: "Stats",
    /** Info-dropdown Session id row: the id itself is a click-to-copy button. */
    sessionIdLabel: "Session id",
    copySessionId: "Copy Session ID",
    /** Info-dropdown list of background processes the conversation started, and its per-row actions (Stop on running rows, Remove on exited ones). */
    processList: "Processes",
    processStop: "Stop",
    processStopTitle: "Stop process",
    processStopConfirm:
      "Stop this background process? It ends at once, and the output it captured is dropped with it.",
    processExited: "exited",
    processRemove: "Remove",
    /** Remove button tooltip: removal also drops the output captured from that process. */
    processRemoveHint: "Remove this entry — the output captured from it is discarded too",
    /** The list heading's text action: removes every exited entry at once; its hint says the captured output goes too. */
    processClearExited: "Clear exited",
    processClearExitedHint:
      "Clear every exited process — the output captured from them is discarded too",
    /** An example task, a saved shortcut or a schedule's prompt about to replace text typed in the composer. */
    replaceTypedTitle: "Replace composer text",
    replaceTyped: "Replace",
    replaceTypedBody:
      "Replace what you typed with this prompt? Your text in the composer is cleared.",
    /** A choice's "Other…" about to empty the composer of text the user typed. */
    clearTypedTitle: "Clear composer text",
    clearTyped: "Clear",
    clearTypedBody: "Clear what you typed to write your own answer?",
    statTokens: "Total Tokens",
    /** Info-dropdown stats list: the tokens bullet's label and its cache-hit-rate parenthetical (rate = cacheRead ÷ all input, e.g. "68%"). */
    statTotalTokens: "Total Tokens",
    statCacheHit: (pct: string) => `cache hit rate ${pct}`,
    statElapsed: "Elapsed",
    statApiTime: "Model API time",
    statToolTime: "Tool wall time",
    usagePartCacheRead: "Cached input",
    usagePartCacheWrite: "Uncached input",
    usagePartOutput: "Output",
    /** Header chip for the open PR the Workspace's branch has; the hover carries its title. */
    statPullRequest: (title: string): string => `Pull request: ${title}`,
    statInput: "Input tokens",
    statCached: "cached",
    statOutput: "Output tokens",
    statTps: "Output TPS",
    /** Copied-stats-line parenthesis wrappers around the cached amount (ASCII with a leading space for en). */
    statParenOpen: " (",
    statParenClose: ")",
    noSessions: "No Sessions yet",
    /** The routed conversation is on a machine with no connection held: not gone, just out of reach from here. */
    sessionOnOfflineMachine: (machine: string) =>
      `This conversation is on ${machine}, which is not connected right now.`,
    sessionOnQuietMachine: (machine: string) =>
      `This conversation is on ${machine}, which isn't answering right now.`,
    sessionOnOfflineMachineUnknown:
      "This server doesn't have this conversation. It may be on a machine this server can't reach right now.",
    /**
     * A link the list does not hold while machines that could hold it are silent: what is known —
     * not here — and where it may be. At most three aliases are named; more end in "and others".
     * `state` says whether those machines are not connected, connected and not answering, or some
     * of each.
     */
    sessionMaybeOnMachines: (
      aliases: readonly string[],
      more: boolean,
      state: "disconnected" | "quiet" | "mixed",
    ) => {
      if (aliases.length === 1 && !more) {
        const why = state === "disconnected" ? "isn't connected" : "isn't answering";
        return `This server doesn't have this conversation. It may be on ${aliases[0]}, but ${aliases[0]} ${why} right now.`;
      }
      const why =
        state === "disconnected"
          ? "aren't connected"
          : state === "quiet"
            ? "aren't answering"
            : "aren't connected or aren't answering";
      return `This server doesn't have this conversation. It may be on ${aliases.join(", ")}${more ? " and others" : ""}, but those machines ${why} right now.`;
    },
    sessionOfflineHint: "It will open as soon as the connection is back.",
    sessionQuietHint: "It will open as soon as the machine answers.",
    /** The machine holding the routed conversation will not show it to this server (403 session_forbidden). */
    sessionRefused: (machine: string | null) =>
      machine === null
        ? "The machine does not let this server see this conversation"
        : `${machine} does not let this server see this conversation`,
    sessionRefusedHint:
      "The conversation is still there, but that machine refuses this server's reads.",
    sessionNotFound: "This conversation does not exist or was deleted",
    sessionNotFoundHint:
      "The conversation this link points to is gone, or you do not have access to it.",
    emptyStream: "Send a message to start the conversation",
    historyLoadFailed: "Could not load the message history",
    machineAway: {
      reconnecting: (alias: string) => `${alias} is reconnecting`,
      reconnectStopped: (alias: string) => `${alias} is out of reach and stopped reconnecting`,
      signInRefused: (alias: string) => `${alias} is out of reach: its stored password was refused`,
      stopped: (alias: string) => `${alias}'s server is stopped`,
      notConnected: (alias: string) => `${alias} is not connected`,
      missing: "This conversation's machine is not on this Project's machine list",
      hint: "The conversation is kept on that machine and loads as soon as the connection is back.",
      openMachines: "Go to Machines",
      details: "Technical details",
    },
    machineRestartNeeded: {
      body: (alias: string) =>
        `${alias} is on a different version, so this conversation won't update by itself. Go to Machines and restart it.`,
      open: "Go to Machines",
    },
    /**
     * A conversation's history coming over from the machine it lives on: the row that stands in
     * for the transcript until its newest messages arrive, the line over the transcript while the
     * rest syncs behind it, and the line under an unfolded output while its whole text arrives.
     * `alias` is null while the machine list has not answered.
     */
    historyTransfer: {
      window: (alias: string | null) =>
        alias === null
          ? "Loading the latest messages"
          : `Loading the latest messages from ${alias}`,
      /** Behind the first paint: the rest of the conversation comes over to this server. */
      fill: "Syncing earlier history",
      /** Behind the first paint: the whole of the outputs the transcript shows folded. */
      heavy: "Syncing full outputs",
      /** Under an unfolded output or thinking block while its whole text arrives. */
      body: "Loading the full text",
      /** On an unfolded output or thinking block the reader did not open (an Expanded view, a search): fetch the whole. */
      bodyLoad: "Load the full text",
      /** The fetch failed: a notice line like the earlier-messages one, the failure in parentheses. */
      bodyFailed: (reason: string) => `[Load failed]: could not load the full text (${reason})`,
      /** The Trace panel bringing a machine's Trace file over before it opens it. */
      trace: (alias: string | null) =>
        alias === null ? "Fetching the Trace" : `Fetching the Trace from ${alias}`,
      /** The machine is not connected and the server reconnects: the attempt, then the seconds. */
      reconnecting: (attempt: number) =>
        `Lost the connection to the machine, reconnecting (attempt ${attempt})`,
      reconnectIn: (seconds: number, attempt: number) =>
        `Lost the connection to the machine, reconnecting in ${seconds} s (attempt ${attempt})`,
      /** Connected, but the machine sent nothing for a while: the server asks it again. */
      asking: (attempt: number) =>
        `The machine is not answering, asking again (attempt ${attempt})`,
      askIn: (seconds: number, attempt: number) =>
        `The machine is not answering, asking again in ${seconds} s (attempt ${attempt})`,
      /**
       * Connected and beating, but nothing else from the machine for a minute (a route stuck over
       * there): nothing is retried, so no attempt and no countdown.
       */
      slow: (alias: string | null) =>
        alias === null
          ? "The machine is connected but has sent no new data for a minute; still waiting"
          : `${alias} is connected but has sent no new data for a minute; still waiting`,
      /** A wait the server names in words this build does not know: said without guessing why. */
      waitingOther: "Waiting for the machine",
      retryNow: "Retry now",
      /** The stream broke its own rules again and again: the read stops, Retry starts it over. */
      broken: "The history transfer broke off; try again",
    },
    statsLabel: "Stats",
    removeImage: "Remove image",
    filesInMessage: (n: number) => `${n} ${n === 1 ? "file" : "files"}`,
    imagesInMessage: (n: number) => `${n} ${n === 1 ? "image" : "images"}`,
    openPreview: "Click to preview",
    showMoreFiles: (n: number) => `Show ${n} more ${n === 1 ? "file" : "files"}`,
    showLess: "Show less",
    memoryChangesTitle: (n: number) => `${n} memory ${n === 1 ? "update" : "updates"}`,
    memoryScopeWorkspace: (key: string) => `Workspace memory (${key})`,
    memoryOpWrite: "Wrote",
    memoryOpEdit: "Edited",
    memoryChangedMark: "Changed in this conversation",
    memoryContentUnavailable: "Content unavailable (the file may have been moved or deleted)",
    memoryRowOpen: "View content",
    /** The memory-change card header's text action: opens the Memory panel on its list (a visible label rather than a second brain glyph beside the card's own). */
    memoryOpenList: "Open memory list",
    memoryBack: "Back to the list",
    memoryEmptyAll: "No memory yet — say “remember …” in a chat to have the agent save one",
    /** Visible label on the Memory panel's header link (not a tooltip-only glyph): says what the click does and where it lands. */
    openAgentMemory: "Manage in agent settings",
    memoryShowMore: (n: number) => `Show ${n} more`,
    /** Sidebar group pagination (#139): the pager's step buttons and the "2/5" readout's accessible name. */
    prevGroupPage: "Previous groups",
    nextGroupPage: "Next groups",
    groupPagePosition: (page: number, total: number) => `Page ${page} of ${total}`,
    contextUsage: "Context usage",
    contextUnknown: "Context usage: unknown until the next request reports it",
    contextComposition: "Context composition",
    contextPartSystemPrompt: "System prompt",
    contextPartToolDefs: "Tool definitions",
    contextPartUserMessages: "User messages",
    contextPartAssistantMessages: "Model messages",
    contextPartToolRequests: "Tool requests",
    contextPartToolResults: "Tool results",
    contextTopTools: "Top 5 tools",
    contextWindowIs: (n: string): string => `Max context ${n}`,
    contextTopToolsHint:
      "Ranked by the context each tool's calls and results occupy (definitions count under “Tool definitions”)",
    contextTopFiles: "Top 5 files",
    contextTopFilesHint:
      "Ranked by the context each file's read_file / edit_file / write_file calls and results occupy; hover a row for the full path",
    contextRankLabel: "Ranking",
    contextRankTools: "Tools",
    contextRankFiles: "Files",
    contextNoFileTraffic: "No file traffic in this context",
    contextUnknownHint:
      "Just compacted — the next request reports the usage, and the composition with it",
    contextBreakdownEmpty: "Nothing in the current context to break down yet",
    contextBreakdownFailed: "Could not read the context composition",
    contextThresholdCutter: "Compaction threshold",
    contextThresholdHover: (n: string): string => `Compaction threshold ${n} (drag to adjust)`,
    /** Tooltip of the hatched stretch of the bar past the cutter: room the model has, unusable before compaction fires. */
    contextBeyondThreshold:
      "Room past the compaction threshold: compaction fires first, so this part is not usable yet",
    contextThresholdTitle: "Change the compaction threshold",
    contextThresholdBody: (agentName: string, old: string): string =>
      `Change ${agentName}'s compaction threshold from ${old} to the value below? It takes effect immediately, including the running conversation.`,
    contextThresholdField: "Compaction threshold (tokens)",
    contextThresholdInvalid: "Must be a whole number above 0",
    contextThresholdCapped: (n: string): string =>
      `Above the model window — the threshold in force will be ${n}`,
    contextThresholdSaved: (n: string): string =>
      `Compaction threshold changed to ${n}; it applies immediately`,
    contextWindowUnderThreshold: (n: string, m: string): string =>
      `This model's context window ${n} is smaller than this agent's compaction threshold ${m}, so compaction actually fires at the edge of the window. Drag the dashed mark in the context panel, or set the threshold below the window in the agent settings — it applies immediately.`,
    contextWindowUnderThresholdAction: "Open agent settings",
    contextWindowUnderThresholdDismiss: "Dismiss",
    contextRefusedHandoff: {
      reason: (said: boolean): string =>
        said ? "The provider refused the last request:" : "The provider refused the last request.",
      advice:
        "This conversation continued from a Trace hand-off note. Most likely too little room was left for compaction: correct this model's context window in the model settings, or lower this agent's compaction threshold (drag the dashed mark in the context panel).",
    },
    slashHint: "Type / for commands",
    switchAgent: "Hand off to another agent — opens a new session on send",
    switchAgentTitle: "Choose agent",
    agentSearchPlaceholder: "Search agents: id / name",
    agentsNoMatch: "No matching agents",
    handoffTargetTitle: (agent: string) => `Sending hands this conversation to ${agent}`,
    handoffRemove: "Remove handoff target",
    skillsSelect: "Skills",
    skillRemove: "Remove skill",
    skillsSearchPlaceholder: "Search skills",
    skillsNoMatch: "No matching skills",
    skillsEmptyHint: "No skills installed yet — add some from the skill library",
    skillsAutoMessage: (names: string[]): string =>
      names.length === 1 ? `use the ${names[0]} skill` : `use the ${names.join(", ")} skills`,
    /** The handoff note's back-link, as one sentence: its accessible name. */
    handoffFrom: (agent: string) => `Handed off from ${agent}'s conversation`,
    /** The handoff note's fixed phrase; the agent follows it as the note's subject. */
    handoffLabel: "Handed off from",
    handoffBack: (title?: string) =>
      title ? `Back to the original conversation: ${title}` : "Back to the original conversation",
    switchModel:
      "New conversation on another model — sending opens a new session that continues this one; this conversation stays as it is",
    switchModelTitle: "New conversation on another model",
    modelSwitchTargetTitle: (model: string) =>
      `Sending opens a new conversation on ${model} that continues this one; this conversation stays as it is`,
    modelSwitchRemove: "Remove the model for the new conversation",
    modelSwitchBusyHint:
      "The new conversation waits for this turn to finish: it continues from this session's record",
    modelSwitchFrom: (prevModel?: string) =>
      prevModel
        ? `New conversation on another model (was ${prevModel}) — continues the original`
        : "New conversation on another model — continues the original",
    /** The model-switch note: its fixed phrase, and the earlier model as its subject (`modelSwitchFrom` is its accessible name). */
    modelSwitchLabel: "New conversation on another model",
    modelSwitchPrev: (model: string) => `was ${model}`,
    modelSwitchAutoMessage: "Continue this conversation on the new model",
    /** The scheduled-task note's fixed phrase; the task's name follows it as the note's subject. */
    scheduledLabel: "Scheduled task",
    /** `[org_trigger]` banner: what the organization scheduler sent this desk or ticket session, folded into one line — this fixed phrase, then the organization's name. */
    orgTriggerLabel: "Organization trigger",
    orgTriggerKinds: {
      init: "Initialization",
      event: "Calendar event",
      mention: "Channel mention",
      ticket_notice: "Ticket notice",
      ticket_work: "Ticket work",
    } as Record<string, string>,
    orgTriggerBudget: (budget: string): string => `budget ${budget}`,
    /** One-line notice of a `[background_task_done]` harness message (run_in_background completion): the collapsed row's whole label. */
    backgroundDone: (kind: "command" | "subagent", status: "completed" | "failed" | "stopped") => {
      const what = kind === "command" ? "Background command" : "Background task";
      if (status === "stopped") return `${what} stopped`;
      return status === "completed" ? `${what} finished` : `${what} failed`;
    },
    emptyGreeting: "Start a new conversation",
    /** Unified step-row titles (same header idiom as workRunning/workDone). */
    mcpConnectTitle: "MCP connect",
    mcpServerList: (servers: string[]): string => servers.join(", "),
    /** One-line result detail: tool count, plus the NAMES of failed servers (reasons live in the expanded server groups). */
    mcpConnectResult: (toolCount: number, failed: string[], waiting: string[]): string => {
      const parts: string[] = [];
      if (toolCount > 0 || (failed.length === 0 && waiting.length === 0)) {
        parts.push(`${toolCount} tool${toolCount === 1 ? "" : "s"} discovered`);
      }
      if (failed.length > 0) parts.push(`unavailable: ${failed.join(", ")}`);
      if (waiting.length > 0) parts.push(`waiting for setup: ${waiting.join(", ")}`);
      return parts.join("; ");
    },
    /** Per-server group row meta inside the expanded connect row. */
    mcpToolsCount: (n: number): string => `${n} tool${n === 1 ? "" : "s"}`,
    mcpServerFailed: "connection failed",
    mcpServerNeedsSetup: "needs setup",
    mcpServerSignIn: "sign-in required",
    mcpConnectAborted: "interrupted — reconnects on the next send",
    compactionTitle: (mode: string): string => (mode === "discard" ? "Clear" : "Compaction"),
    compactionRunning: (mode: string): string => (mode === "discard" ? "Clearing" : "Compacting"),
    compactionDone: (mode: string): string => (mode === "discard" ? "Cleared" : "Compacted"),
    compactionWork: "Work",
    compactionResult: "Result",
    modelChanged: (from: string, to: string): string => `Model switched · ${from} → ${to}`,
    modelChangedByTrace: (from: string, to: string): string =>
      `Model switched · ${from} → ${to} · handed over by Trace`,
    modelChangedByTraceHint: (tracePath?: string): string =>
      tracePath
        ? `No summary: the previous model was unavailable or its compaction failed, so the new one reads the earlier Trace file when it needs to: ${tracePath}`
        : "No summary: the previous model was unavailable or its compaction failed, so the new one reads the earlier Trace file when it needs to",
    compactionDegradedHint: (
      why: string | null,
      errorMessage: string | undefined,
      room: boolean,
    ): string => {
      // The retry line's cause sits inside parentheses, lower-case; here it starts a line.
      const cause = why === null ? null : `${why.charAt(0).toUpperCase()}${why.slice(1)}`;
      return [
        cause !== null && errorMessage !== undefined
          ? `${cause}: ${errorMessage}`
          : (cause ?? errorMessage),
        "No full summary could be written; the next context opens with a Trace hand-off note.",
        room
          ? "Most likely too little room was left for compaction: correct this model's context window, or lower the compaction threshold."
          : undefined,
      ]
        .filter((line) => line !== undefined)
        .join("\n");
    },
    compactionFailed: (status: string, errorMessage?: string): string => {
      if (status === "aborted") return "aborted, keeping current context";
      const detail = errorMessage !== undefined ? ` (${errorMessage})` : "";
      // fatal = the next context could not be opened. Old Traces' abandoned compactions:
      // retryable = given up this time, retried at the next trigger; legacy "failed" = either.
      if (status === "fatal") {
        return `failed${detail}, the next context could not be opened; keeping current context`;
      }
      if (status === "retryable") {
        return `failed${detail}, keeping current context; retries at the next trigger`;
      }
      return `failed${detail}, keeping current context`;
    },
    unknownTool: "(unknown tool)",
    /**
     * Short display names for the built-in tools, keyed by the name the model calls them
     * by. The tool-call card shows these while the Appearance switch is on; a tool absent
     * from this table (MCP tools, names only older Traces carry) renders as itself.
     */
    toolAliases: {
      read_file: "read",
      write_file: "write",
      edit_file: "edit",
      exec_command: "exec",
      input_command: "follow",
      run_subagent: "subagent",
      input_subagent: "communicate",
    } as Record<string, string>,
    workRunning: "Running",
    workDone: "Done",
    workFailed: "Run failed",
    workStopped: "Stopped",
    workRetryStep: (n: number) => `Retry #${n}`,
    previousWorkStep: "Previous step",
    nextWorkStep: "Next step",
    latestWorkStep: "Latest step",
    waitingWorkStep: "Review pending step",
    workElapsed: "Total time",
    workStepWords: ["Step ", ""],
    workStepJump: "Go to step",
    workGroupSteps: (n: number) => `${n} ${n === 1 ? "step" : "steps"}`,
    approvalWaiting: "awaiting approval",
    copyCode: "Copy code",
    copyReply: "Copy reply",
    a2ui: {
      lang: "en",
      fill: "Fill in",
      other: "Other…",
      recommended: "Recommended",
      note: "Note",
      tip: "Tip",
      caution: "Caution",
      warning: "Warning",
      composing: "Composing…",
      cannotShow: (reason: string) => `This component can't be shown: ${reason}`,
      diagram: "Diagram",
      showSource: "Show source",
      stepUp: "Increase",
      stepDown: "Decrease",
      invalid: "Not a valid value",
      choose: "Choose…",
      conditions: {
        clear: "Clear",
        "partly-cloudy": "Partly cloudy",
        cloudy: "Overcast",
        fog: "Fog",
        drizzle: "Drizzle",
        rain: "Rain",
        "heavy-rain": "Heavy rain",
        thunder: "Thunderstorm",
        snow: "Snow",
        sleet: "Sleet",
        wind: "Windy",
      },
      asOf: (time: string) => `As of ${time}`,
      source: (name: string) => `Source: ${name}`,
      feelsLike: "Feels like",
      humidity: "Humidity",
      wind: "Wind",
      precipitation: "Precipitation",
      high: "High",
      low: "Low",
      hourly: "Next hours",
      daily: "Coming days",
      today: "Today",
      weather: "Weather",
      clock: "Clock",
      countdown: "Countdown",
      metrics: "Metrics",
      localTime: "Local time",
      countdownDone: "Time's up",
      unitDays: "days",
      unitHours: "hours",
      unitMinutes: "min",
      unitSeconds: "sec",
      done: "Done",
      deltaUp: "up",
      deltaDown: "down",
      chartKind: {
        line: "Line chart",
        area: "Area chart",
        bar: "Bar chart",
        pie: "Pie chart",
        scatter: "Scatter plot",
        histogram: "Histogram",
        gauge: "Gauge",
      },
      categories: (n: number) => `${n} ${n === 1 ? "category" : "categories"}`,
      seriesCount: (n: number) => `${n} series`,
      resources: "System resources",
      cpu: "CPU",
      memory: "Memory",
      swap: "Swap",
      disk: "Disks",
      network: "Network",
      load: "Load",
      uptime: "Uptime",
      received: "Received",
      sent: "Sent",
      lastReadings: (n: number) => `Last ${n} readings`,
    },
    forkSession: "Fork chat from here",
    forkSessionConfirmBody:
      "This copies the conversation up to this reply into a new chat. The original chat stays unchanged.",
    forkSessionConfirmAction: "Fork",
    forkSessionFailed: "This reply could not be located. Refresh and try again.",
    copyMessage: "Copy message",
    deleteSession: "Delete chat",
    renameSession: "Rename chat",
    renameSessionLabel: "Title",
    deleteSessionConfirm: (title: string) =>
      `Delete "${title}"? Its messages and Trace will be removed permanently.`,
    /** Parked draft conversations (unsent new chats living in the sidebar list — see draft-sessions.ts). */
    draftGroup: "Drafts",
    draftUntitled: "(untitled draft)",
    deleteDraft: "Delete draft",
    deleteDraftConfirm: (title: string) =>
      `Delete draft "${title}"? Unsent content will be discarded.`,
    archiveSession: "Archive",
    unarchiveSession: "Unarchive",
    /** Per-row ellipsis overflow menu (pin / rename / archive / delete live inside it) and the row-level pin. */
    pinSession: "Pin",
    unpinSession: "Unpin",
    pinnedSession: "Pinned",
    /** The hover ellipsis button that opens the row's full context menu. */
    moreActions: "More actions",
    /** The bare "More" of a row that counts nothing (the UI package's MoreRow default). */
    loadMore: "More",
    /** A list's one reveal row (a sidebar group, time mode's whole list, an archive group): n = conversations that list still hides; a click shows ten more, fetching when the loaded ones run out. */
    expandRestSessions: (n: number) => `Show ${n} more ${n === 1 ? "chat" : "chats"}`,
    sessionSource: {
      user: "User",
      api: "API",
      schedule: "Scheduled",
      cli: "CLI",
      workbench: "Workbench",
    },
    archivedStub: {
      note: "This chat is archived. Unarchive it to read it; it returns to the sidebar.",
    },
    /** The skills note's fixed phrase (the count picks the plural); the skill names follow it as `nameList`. */
    skillsLabel: (count: number): string => `Using skill${count === 1 ? "" : "s"}`,
    /** Names listed after a note's fixed phrase (the skills). */
    nameList: (names: string[]): string => names.join(", "),
    /** Composer "+" extension menu (image upload, file attachment, goal mode) and the goal chip. */
    plusMenu: "More input options",
    uploadImage: "Upload image",
    uploadImageDesc: "Attach images to this message",
    uploadFile: "Upload file",
    uploadFileDesc: "Saved to the session scratchpad; the model reads them by path",
    removeFile: "Remove file",
    /** Overlay covering the chat area while files are dragged over it (drag-and-drop upload). */
    dropFilesTitle: "Drop files to attach",
    dropFilesDesc: "Images and files are added to the message draft",
    /** Toast when non-image files are dropped in goal mode (the objective carries images only). */
    dropFilesGoalHint: "Goal mode takes images only; the files were not attached.",
    /** A paste too long for the text box, attached as a text file instead. */
    longPasteAttached: (name: string): string =>
      `The pasted text was long, so it was attached as ${name}.`,
    goalMode: "Goal mode",
    goalModeDesc: "Loop until the goal completes",
    goalBudgetLabel: "Token budget",
    goalBudgetUnlimited: "Budget unlimited",
    goalBudgetValue: (value: string): string => `Budget ${value}`,
    goalBudgetPlaceholder: "e.g. 500k",
    goalBudgetHint: "Use a k/m suffix; leave blank for no budget limit",
    goalBudgetInvalid:
      "Invalid budget: use a positive number with an optional k/m suffix (500k, 2m)",
    goalBudgetSave: "Save budget",
    goalRemove: "Exit goal mode",
    /** The remove label of a composer switch's chip (a plugin's mode, e.g. Plan mode). */
    switchOff: (title: string): string => `Turn off ${title}`,
    /** The end of a "+" menu row for a composer mode the Agent lacks: picking it installs the plugin on the Agent, then turns the mode on. */
    switchInstall: "Install",
    switchInstalling: "Installing…",
    /** The notice above the composer when goal mode is engaged on an Agent without the goal plugin, and its install button. */
    goalPluginMissing: "Goal mode needs the goal plugin: install it on this Agent to start a goal.",
    goalPluginInstall: "Install on this Agent",
    /** Label of the collapsed card a harness-injected user message renders as (a stop hook's continue, a goal round's protocol, a user_prompt hook's expansion). */
    harnessInjected: "Injected by the harness",
    /** The goal line's fixed phrase; the objective follows it as the line's subject. */
    goalLabel: "Goal",
    goalProgress: (rounds: number, tokens: string): string => `round ${rounds} · tokens ${tokens}`,
    goalStatus: {
      active: "running",
      complete: "complete",
      blocked: "blocked",
      budget_limited: "budget exhausted",
      aborted: "interrupted",
    } as Record<string, string>,
    linkMenu: {
      openInBuiltinBrowser: "Open in built-in browser",
      openInChromeTab: "Open in agent's Chrome tab",
      openExternal: "Open in system browser",
      openInNewTab: "Open in new tab",
      copyLink: "Copy link address",
    },
  },

  /** Feishu-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  feishu: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "Once bound, messages sent to the Feishu bot flow into this conversation, and the AI's replies are sent back to Feishu as plain text. You need a self-built Feishu app with the bot capability and the message-receive event subscribed in long-connection mode.",
    appId: "App ID",
    appSecret: "App Secret",
    /** Shown while a saved secret exists: submitting an empty field keeps it. */
    appSecretKeepHint: "Leave empty to keep the saved App Secret",
    /** The stored-secret row's clear checkbox (the models-page clear idiom). */
    clearSecret: "Clear stored App Secret",
    baseDomain: "API domain",
    baseDomainHint: "https://open.feishu.cn for Feishu, https://open.larksuite.com for Lark",
    invalidDomain: "The domain must be an http(s) URL",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "Message the bot once in Feishu first, so it knows which chat to send to",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "Create a self-built app in the Feishu developer console",
      "Enable the bot capability for the app",
      "Subscribe to the message-receive event, with the subscription mode set to long connection",
      "Copy the App ID and App Secret from the credentials page into the form above",
      "Publish an app version, get it approved, then message the bot once in Feishu",
    ],
  },

  /** Telegram-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  telegram: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "Once bound, messages sent to the Telegram bot flow into this conversation, and the AI's replies are sent back to Telegram as plain text. Create a bot with @BotFather and paste its Bot Token — no public URL is needed.",
    botToken: "Bot Token",
    /** Shown while a saved token exists: submitting an empty field keeps it. */
    botTokenKeepHint: "Leave empty to keep the saved Bot Token",
    /** The stored-token row's clear checkbox (the models-page clear idiom). */
    clearToken: "Clear stored Bot Token",
    /**
     * The Bot Token field's corner link. Telegram has no developer console — the token is
     * issued by @BotFather inside the app — so this channel names the destination instead
     * of borrowing the shared "open developer console" label.
     */
    openBotFather: "Open @BotFather",
    invalidToken: "The Bot Token looks like <digits>:<secret>, as issued by @BotFather",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "Message the bot once in Telegram first, so it knows which chat to send to",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "Open @BotFather in Telegram and send /newbot to create a bot",
      "Name it as prompted, then copy the Bot Token @BotFather returns into the form above",
      "Find the bot in Telegram and send it one message",
    ],
  },

  /** QQ-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  qq: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "Once bound, messages sent to the bot in QQ flow into this conversation, and the AI's replies are sent back to QQ. Create a bot on the QQ open platform and set its event subscription to WebSocket — no public URL is needed.",
    appId: "App ID",
    appSecret: "App Secret",
    /** Shown while a saved secret exists: submitting an empty field keeps it. */
    appSecretKeepHint: "Leave empty to keep the saved App Secret",
    /** The stored-secret row's clear checkbox (the models-page clear idiom). */
    clearSecret: "Clear stored App Secret",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat: "Message the bot once in QQ first, so it knows which chat to send to",
    /**
     * The rule that shapes this whole channel, stated where it is first needed rather than
     * left for the user to infer from a reply that never arrives.
     */
    repliesOnly:
      "QQ only lets a bot reply to a message you just sent it — it cannot start one. So a turn you begin in the web app is not mirrored to QQ, and once a few minutes have passed since your last QQ message, replies can no longer be delivered either. Send the bot another message in QQ to continue.",
    /** The passive-reply budget, in the terms a user experiences it. */
    replyBudget:
      "One QQ message can receive at most 4 replies (5 in a group). When a run produces more than that, the last one carries the rest combined — nothing is lost, it just arrives as a single message.",
    /** Scan-to-connect: the button, and the states it moves through. */
    scanStart: "Connect by QR",
    scanStarting: "Generating code…",
    /** In the setup fold: what scanning saves the user, in one line. */
    scanHint:
      "Or connect by QR: authorize in QQ by scanning, with no App ID or App Secret to copy by hand.",
    scanQrLabel: "QQ bot authorization QR code",
    scanWaiting: "Waiting to be scanned in QQ…",
    scanSteps:
      "Scan the code with QQ on your phone, then pick the bot to authorize on the page it opens and confirm.",
    /** Shown only after a code has actually lapsed and been replaced. */
    scanRefreshed: "The previous code expired; this is a new one.",
    /** Why the secret is safe to obtain this way — the question a careful user will ask. */
    scanPrivacy:
      "The credentials are received and stored by the server; the decryption key never reaches this browser.",
    scanDone: (appId: string): string =>
      `Saved the credentials for bot ${appId} — the connection can be enabled now`,
    scanFailed: (reason: string): string => `Scan-to-connect failed: ${reason}`,
    /** Shown when replacing lapsed codes stopped being worth another round trip. */
    scanExpiredRepeatedly:
      "The code kept expiring before it could be scanned. Try starting a new scan in a moment.",
    /** Why the scan button is gated while this channel holds the connection. */
    scanDisableFirst: "Disable the connection before rebinding by scan",
    /** Separates the scan path from the manual one; the fields below are the fallback, not the default. */
    scanOrManual: "Or enter them by hand",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "Register as a developer on the QQ open platform and create a bot",
      "Copy the App ID and App Secret from the development settings page into the form above",
      "Set the event subscription mode to WebSocket — leave the callback URL empty",
      "Add your own QQ account or a test group to the sandbox allowlist",
      "Find the bot in QQ and send it one message",
    ],
  },

  /** WeChat-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  wechat: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "Once bound, messages sent to the bot in WeChat arrive in this conversation and the AI's replies go back to WeChat. Binding is a QR code scanned in WeChat — no public address, and no credential to apply for in any console.",
    /** The stored-token row's clear checkbox (the models-page clear idiom). */
    clearToken: "Clear stored Bot Token",
    /** Why this channel's form has no credential fields at all. */
    scanOnly:
      "A WeChat bot's credential comes only from scanning: there is no App ID or secret to fill in by hand.",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat:
      "Send the bot a message in WeChat first, so it knows which conversation to reply to",
    /**
     * The channel's shape, stated below its controls rather than left in a collapsed fold:
     * a user who binds it and then writes in a group sees nothing arrive.
     */
    directOnly:
      "This channel carries direct chats with the bot only; group messages never reach it.",
    /** What travels, and the one inbound kind that does not. */
    media:
      "Text, images and files travel in both directions. A voice message arrives as WeChat's own transcription of it; a recording WeChat could not transcribe cannot be read.",
    /** Scan-to-connect: the button, and the states it moves through. */
    scanStart: "Connect by scanning",
    /** The same control once a binding exists: scanning again replaces the stored credential. */
    scanRescan: "Scan again",
    scanStarting: "Generating the code…",
    scanQrLabel: "WeChat bot authorization QR code",
    scanWaiting: "Waiting for the code to be scanned in WeChat…",
    scanSteps: "Scan the code with WeChat on your phone, then confirm the authorization there.",
    /** Scanned but not yet confirmed: the phone is waiting, not this panel. */
    scanScanned: "Scanned — confirm the authorization on your phone.",
    /** Shown only after a code has actually lapsed and been replaced. */
    scanRefreshed: "The previous code lapsed; this one is new.",
    /** Why the credential is safe to obtain this way — the question a careful user will ask. */
    scanPrivacy:
      "The credential is received and stored by the server; it never reaches the browser.",
    scanDone: (botId: string): string =>
      `Saved the credential for bot ${botId} — the connection can be enabled now`,
    scanFailed: (reason: string): string => `Connecting by scan failed: ${reason}`,
    /** Shown when replacing lapsed codes stopped being worth another round trip. */
    scanExpiredRepeatedly:
      "The code lapsed before it was scanned several times over. Try again later.",
    /** The platform stopped accepting pairing codes for this scan. */
    scanBlocked:
      "Too many wrong pairing codes, so this scan is spent. Start a new one in a little while.",
    /** Not a failure: the bot is already bound here, so no new credential was issued. */
    scanAlreadyBound:
      "This bot is already bound, here or somewhere else, so no new token was issued. If this conversation is the one that should have it, unbind the bot where it is in use and scan again.",
    /** Why the scan button is gated while this channel holds the connection. */
    scanDisableFirst: "Disable the connection before rebinding it by scan",
    /** The pairing-code step: WeChat shows digits on the phone that must be typed here. */
    verifyPrompt: "Your phone is showing a number. Enter it to continue:",
    verifyLabel: "Pairing code",
    verifySubmit: "Confirm",
    verifySubmitting: "Submitting…",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "Press “Connect by scanning” above to generate the code",
      "Scan it with WeChat on your phone",
      "If your phone shows a number, type it into the panel",
      "Confirm the authorization on your phone; the credential is saved automatically",
      "Find the bot in WeChat and send it one message",
    ],
  },

  /** Discord-channel strings of the messaging binding editor (channel-neutral ones live under `messaging`). */
  discord: {
    /** The what-binding-does FAQ fold's body (this channel's flavor). */
    intro:
      "Once bound, direct messages to the Discord bot — and messages that @-mention it in a server channel or thread — flow into this conversation, and the AI's replies are sent back to the same channel. Create an application in the Discord developer portal, add a bot to it and paste its token — no public URL is needed.",
    botToken: "Bot Token",
    /** Shown while a saved token exists: submitting an empty field keeps it. */
    botTokenKeepHint: "Leave empty to keep the saved Bot Token",
    /** The stored-token row's clear checkbox (the models-page clear idiom). */
    clearToken: "Clear stored Bot Token",
    /** The Bot Token field's corner link: the developer portal's application list. */
    openPortal: "Open developer portal",
    invalidToken:
      "The Bot Token looks like three dot-separated segments, as copied from the Bot page of the developer portal",
    /** Why "send test message" is disabled before the bot has ever been messaged. */
    testMessageNoChat:
      "Message the bot once in Discord first, so it knows which channel to send to",
    /**
     * The rule that cannot wait for a collapsed fold: a server channel delivers only messages
     * that @-mention the bot, so a user who writes without the mention sees nothing arrive.
     */
    mentionOnly:
      "In a server channel or thread the bot reads only messages that @-mention it; direct messages reach it as they are.",
    /** The setup FAQ fold's steps. */
    setupSteps: [
      "Open the Discord developer portal, create an application, and on its Bot page reset the token and copy it into the form above",
      "Under OAuth2 → URL Generator pick the bot scope with the Send Messages, Read Message History and Attach Files permissions, then open the generated link to add the bot to your server",
      "@-mention the bot in a channel, or send it a direct message",
    ],
  },

  /**
   * Session ↔ messaging-bot binding: the dock panel, the row action + dialog, and the
   * channel-neutral editor strings (per-channel fields live under `feishu` / `telegram` /
   * `qq` / `wechat` / `discord`).
   */
  messaging: {
    panelTitle: "Remote control",
    /** Session-row context-menu action. */
    bindAction: "Remote control",
    dialogTitle: "Remote control",
    /** The channel selector (always live: each channel's config is saved independently). */
    channelLabel: "Channel",
    channelName: {
      feishu: "Feishu",
      telegram: "Telegram",
      qq: "QQ",
      wechat: "WeChat",
      discord: "Discord",
    },
    /**
     * Shared link labels: the tutorial (in the setup FAQ fold) and, at the credential field's
     * corner, the developer console — the latter only for the channels that have one. A
     * channel whose credential is issued elsewhere names that destination itself (Telegram's
     * `telegram.openBotFather`).
     */
    tutorial: "Open tutorial",
    console: "Open developer console",
    /** The connection toggle (flips immediately, using the stored credentials). */
    enabled: "Enable connection",
    /** The toggle's own tooltip: the switch IS the bind/unbind control, which a label reading "enable" does not say. */
    bindByEnableHint:
      "Enabling binds this bot to this conversation; turning it off releases it. The credentials stay saved either way.",
    /** Why the toggle is gated while the form has unsaved edits. */
    saveBeforeEnable: "Save the credentials first, then enable the connection",
    test: "Test connection",
    testing: "Testing…",
    testOk: (ms: number): string => `Connected (${ms}ms)`,
    /** Success feedback naming the account the credentials sign in as (Telegram: the bot's @username). */
    testOkAs: (account: string, ms: number): string => `Connected as ${account} (${ms}ms)`,
    testFail: (reason: string): string => `Connection failed: ${reason}`,
    /** Second line on a successful Telegram test whose bot still has Group Privacy on; the remedies live in the troubleshooting fold, which outlasts a toast. */
    testPrivacyOn:
      "Group Privacy is on for this bot: it receives no ordinary messages in any group where it is not an administrator. See Troubleshooting below.",
    sendTestMessage: "Send test message",
    sendingTestMessage: "Sending…",
    testMessageSent: "Test message sent",
    statusLabel: "Connection status",
    statusLastKnown: "Last known status",
    status: {
      disconnected: "Not connected",
      connecting: "Connecting",
      connected: "Connected",
      error: "Connection error",
    },
    /** Why the enable switch is gated while the OTHER channel holds the connection. */
    otherEnabledHint: (other: string): string =>
      `Only one channel can be enabled per conversation: turn off the ${other} connection first`,
    /**
     * Why the enable switch is gated while the selected channel has no stored credential — one
     * per channel, because what is missing differs: a scan, typed fields, or either.
     */
    credentialMissingHint: {
      feishu: "Enter and save the App ID and App Secret first, then enable the connection",
      telegram: "Enter and save the Bot Token first, then enable the connection",
      discord: "Enter and save the Bot Token first, then enable the connection",
      qq: "Scan the QR code, or enter and save the App ID and App Secret, then enable the connection",
      wechat: "Scan the QR code to link WeChat first, then enable the connection",
    },
    /** Why the clear checkbox is gated while the channel's connection is enabled. */
    disableBeforeClearHint: "Disable the connection before clearing the credential",
    /** The saved delivery option: render a reply's Markdown in the channel's own markup. */
    renderMarkdown: "Render Markdown",
    /**
     * Its disclosure, beside the label. One per channel, because what a channel can show is
     * the whole of what the reader needs to know here — a shared sentence would have to say
     * "depending on the channel", which answers nothing.
     */
    renderMarkdownHelpFeishu:
      "A reply's Markdown arrives as formatting instead of as `**characters**`. Feishu renders it as a card: headings, bold, italic, strikethrough, code and fenced code blocks, lists, quotes, rules, links and tables. A table longer than five rows arrives as a code block so no row is hidden. If Feishu refuses the card, the reply is sent as plain text rather than lost.",
    renderMarkdownHelpTelegram:
      "A reply's Markdown arrives as formatting instead of as `**characters**`. Telegram shows bold, italic, strikethrough, links, inline code and code blocks; it has no headings, lists or tables, so a heading becomes a bold line, list markers become part of the text, and a table arrives as a code block. If Telegram refuses the formatting, the reply is sent as plain text rather than lost.",
    renderMarkdownHelpQQ:
      "A reply's Markdown arrives as formatting instead of as `**characters**`. QQ shows headings, bold, italic, strikethrough, lists, quotes, rules and links; it has no code formatting and no tables, so a code block arrives as plain lines and a table as its rows. If QQ refuses the formatting, the reply is sent as plain text — which costs one more of the few replies QQ allows per message.",
    renderMarkdownHelpWeChat:
      "A reply's Markdown arrives as formatting instead of as `**characters**`. WeChat reads Markdown itself and shows the most of the four channels: headings, bold, strikethrough, lists, quotes, rules, links, inline code, code blocks and tables all render. What it cannot show keeps its words and loses its markers — headings past the fourth level, italics around Chinese text, and inline images, which become links.",
    renderMarkdownHelpDiscord:
      "A reply's Markdown arrives as formatting instead of as `**characters**`. Discord reads Markdown itself: headings up to the third level, bold, italic, strikethrough, lists, quotes, links, inline code and code blocks all render. It has no tables and no horizontal rules, so a table arrives as a code block and a rule as a short dash line; a heading past the third level becomes a bold line.",
    /** The saved delivery option: one message per non-blank line of a reply. */
    linePerMessage: "One message per line",
    /** Its disclosure, beside the label: what the option does to a reply, and its two edges. */
    linePerMessageHelp:
      "Each non-blank line of a reply is sent as its own message, so an answer written as several spoken lines arrives as several messages. Past a per-reply limit the remaining lines are combined into one last message rather than dropped.",
    /** The saved delivery option: hold a run's working notes, send its last reply only. */
    finalReplyOnly: "Final reply only",
    /** Its disclosure, beside the label: what the option changes, and what it costs. */
    finalReplyOnlyHelp:
      "Sends only the last thing the assistant says in a run, when the run ends; the notes it writes between tool calls stay in the web app. The cost is hearing nothing while a long run is under way. The approval reminder is not a reply and still arrives immediately.",
    /**
     * Appended to the option's explanation on QQ only. Not a nuance of the same trade but a
     * different outcome — silence on the other two channels, lost output here — which the
     * channel-neutral sentence above would leave the user to discover from an empty chat.
     */
    finalReplyOnlyQQWarning:
      "QQ can only answer an inbound message, and that anchor expires after about five minutes: with this on, a run taking longer delivers nothing at all.",
    /** Enabled-row indicator's tooltip / sr text (the small per-channel glyph on the session row). */
    enabledIndicator: {
      feishu: "Feishu connection enabled",
      telegram: "Telegram connection enabled",
      qq: "QQ connection enabled",
      wechat: "WeChat connection enabled",
      discord: "Discord connection enabled",
    },
    /**
     * Delivery observability under the toggle: has anything arrived, and did the last one get
     * through. Both readings belong to the LIVE CONNECTION and start over on a re-enable or a
     * credential save, so the empty case names that scope instead of reading as "never".
     * Each failure line carries its own time: nothing clears it on a later success, and a
     * title= is unreachable on touch.
     */
    inboundLastAt: (when: string) => `Last message received: ${when}`,
    inboundNone: "No message has arrived since this connection opened",
    deliveryFailedInbound: (when: string, detail: string) =>
      `A message arrived at ${when} but its task never started: ${detail}`,
    deliveryFailedSend: (when: string, detail: string) =>
      `The task ran but its reply failed to go out at ${when}: ${detail}`,
    /**
     * WeChat only, in the delivery-failure line's place: replies the platform would not take
     * yet are held for the user's next WeChat message, which is not a failure.
     */
    repliesHeld: (when: string) =>
      `Replies waiting since ${when}: WeChat accepts only a limited number of the bot's replies, and only for a while after you message it. They go out as soon as you next message the bot in WeChat.`,
    /** A connection failure the connection has since recovered from (lastError is gone by then). */
    lastConnectionError: (when: string, detail: string) =>
      `The connection dropped at ${when}: ${detail}`,
    /** The collapsed FAQ folds below the save area. */
    faqSetupTitle: "Set up the bot",
    faqWhatTitle: "What binding does",
    /** The channel-neutral half of that fold: how the same bot moves between conversations. */
    faqWhatBinding:
      "The same bot can stay saved in several conversations, but only one of them may have its connection enabled at a time. To move it, turn the connection off where it is on and enable it here — no credential has to be deleted.",
    faqTroubleTitle: "Troubleshooting",
    /** Troubleshooting entries (bot must be messaged once; connection errors point at credentials; one poller per Telegram token; Telegram Group Privacy withholds group messages from a non-admin bot; QQ answers only a message just sent; WeChat direct chats only; WeChat's per-message reply budget and window). */
    troubleNoChat:
      "“Send test message” disabled? The bot must have received one message first, so it knows which chat to send to.",
    troubleConnError:
      "Connection status shows an error? Check the credentials; for Feishu also confirm the API domain and the long-connection event subscription.",
    troubleOnePoller:
      "Telegram reports that another program is polling? A Bot Token serves exactly one program at a time — close the other PenguinHarness server or bot script using it, or give this conversation a bot of its own. A getUpdates you run by hand (a curl to see what Telegram has queued) is that other program too: disable the connection here before running one. Inspecting them by hand can also discard them — any call you pass an offset to confirms everything before it, and the app's own next connect drops the backlog — so retest with a freshly sent message rather than the ones you just looked at.",
    troubleGroupPrivacy:
      "The bot ignores everything you say in a Telegram group? Telegram's Group Privacy is on by default, and under it a bot that is not an administrator of the group receives only commands addressed to it (such as /start@your_bot) and replies to its own messages — ordinary group messages are never delivered at all, and the connection itself looks perfectly healthy. Making the bot an administrator of that group fixes it on its own, since administrators always receive every message. Otherwise turn Group Privacy off with /setprivacy in @BotFather, then remove the bot from the group and add it back — a group it is already in does not pick up the change.",
    /** WeChat has no group inbound at all — the answer to "I @-ed it in a group and nothing happened". */
    troubleWeChatDirect:
      "The WeChat channel receives direct chats only: @-mentioning the bot in a group does nothing at all. Message it directly instead.",
    /** Discord delivers a server-channel message only when it @-mentions the bot — the answer to "I wrote in the channel and nothing happened". */
    troubleDiscordMention:
      "The bot ignores what you write in a Discord server channel? It reads only messages that @-mention it there (this needs no privileged intent in the developer portal, so nothing has to be switched on). Start the message with @the-bot, or send it a direct message.",
    /** Direct messages to a bot need a shared server and the user's own DM setting. */
    troubleDiscordDm:
      "A direct message to the bot never arrives, or the reply fails with “does not accept direct messages”? Discord only routes DMs between a bot and a user who share a server, and the user's privacy settings for that server must allow direct messages from its members.",
    /** WeChat's reply budget and window — the answer to "replies arrive combined, or late". */
    troubleWeChatReplyWindow:
      "Replies in WeChat arrive combined, or late? WeChat lets the bot send about 10 messages for each message you send it, and only for a while after your last one. A run that produces more is combined into fewer messages, and anything WeChat will not take yet is held and sent as soon as you next message the bot.",
    /** The QQ-only failure a user will otherwise read as "the bot is broken". */
    troubleQQPassive:
      "No replies arriving in QQ? QQ only lets a bot answer a message you just sent: a turn started in the web app is not mirrored there, and replies stop being deliverable a few minutes after your last QQ message. Send another message in QQ to continue.",
    troubleNoGroupInbound:
      "Sending in a group but the panel still says no message has arrived? Read that line as evidence only about a message sent after it: it covers the current connection alone, and disabling and re-enabling the connection — or saving the credential again — opens a new one and starts it over. So send a fresh one now. If the line still reports nothing, Telegram is not delivering it and nothing on this machine can change that: confirm the bot is still in that group; if you have just turned Group Privacy off in @BotFather, remove the bot from the group and add it back, because an existing group does not pick up the change; and confirm nothing else is polling the same token — including a getUpdates you ran yourself (see above). Telegram channel posts are not supported either — this connection handles groups and direct chats only.",
    /**
     * A conversation that lives on a machine: its bot connects from that machine, not from this
     * server. The dock panel and the dialog say where, above the channels.
     */
    runsOn: (alias: string) => `Connects from ${alias}`,
    /**
     * In the "what binding does" fold, for a conversation on a machine: what running there means
     * for the connection, for a QR login, and for this app being away.
     */
    machineHelp: (alias: string) =>
      `This conversation lives on ${alias}, so its bot runs there. ${alias} opens the connection to the platform itself: it needs outbound access to the platform, and no public URL. A QR login signs in ${alias}, not this computer. The bot keeps answering while this app is closed or cut off from ${alias}, for as long as that machine's server runs.`,
    /**
     * The notice over a machine conversation's editor while the machine is out of reach: why, in
     * the Machines page's terms; whether the bot still answers; and how old the state shown under
     * it is (null: nothing was ever read from it in this browser). The editor is read-only then.
     */
    machineUnreachable: (
      alias: string,
      state: "reconnecting" | "reconnectStopped" | "signInRefused" | "stopped" | "notConnected",
      asOf: string | null,
    ): string => {
      const why = {
        reconnecting: `${alias} is reconnecting.`,
        reconnectStopped: `${alias} stopped reconnecting; retry it from the Machines page.`,
        signInRefused: `${alias} refused this server's sign-in; change its SSH settings on the Machines page.`,
        stopped: `${alias}'s server is stopped; start it from the Machines page.`,
        notConnected: `${alias} is not connected; enable it from the Machines page.`,
      }[state];
      const bot =
        state === "stopped" || state === "notConnected"
          ? "The bot does not answer until that server runs."
          : `The bot connects from ${alias}, not from here, so it keeps answering while that machine's server runs.`;
      const shown =
        asOf === null
          ? "Its settings show here once the machine is back."
          : `Showing its state as of ${asOf}; changes wait until the machine is back.`;
      return `${why} ${bot} ${shown}`;
    },
    /** The same notice when the conversation's machine is not on this Project's list at all. */
    machineMissing:
      "This conversation's machine is not on this Project's machine list, so its connection cannot be read or changed from here.",
    /** Enabling refused: the bot is connected on another server this one can see (null: this server). */
    accountHeldOn: (where: string | null) =>
      `This bot is already connected on ${where ?? "this server"}. Turn it off there first, then enable it here.`,
    /** After enabling: the machines that could not be asked whether they hold the bot, and why not. */
    holdersUnchecked: (
      machines: ReadonlyArray<{
        alias: string;
        reason: "not_connected" | "older_build" | "failed";
      }>,
    ) => {
      const reason = {
        not_connected: "not connected",
        older_build: "needs an update",
        failed: "did not answer",
      };
      const list = machines.map((m) => `${m.alias} (${reason[m.reason]})`).join(", ");
      return `Enabled without asking ${list}. If the same bot is connected there too, turn it off there: a bot runs in one place at a time.`;
    },
  },

  /** Subagents side panel: call-graph of the latest Task + the selected child conversation. */
  subagentPanel: {
    topologyLabel: "Call graph",
    mainSessionNote: "The main conversation stays in the chat area",
    empty: "No subagents in the current task yet",
    nodeRunning: "running",
    nodeDone: "done",
    openAsSession: "Jump to this session",
    subagentGone: "This subagent session no longer exists and could not be revived",
  },

  files: {
    title: "Files",
    audioPlay: (name: string) => `Play ${name}`,
    audioPause: (name: string) => `Pause ${name}`,
    audioSeek: (name: string) => `Position in ${name}`,
    audioPosition: (elapsed: string, total: string) => `${elapsed} of ${total}`,
    audioLoading: (name: string) => `Loading ${name}`,
    audioUnavailable: (name: string) =>
      `Cannot play ${name}: the file is missing or its format is not supported.`,
    upload: "Upload",
    download: "Download",
    /** Desktop shell's own window only: opens the previewed file's directory in the OS file manager. */
    revealInFolder: "Show in folder",
    /** Row / preview context menu: the two entries both kinds carry, then the kind-specific one. */
    copyPath: "Copy relative path",
    addToChat: "Add to conversation",
    addSelectionToChat: "Add selection to conversation",
    uploadHere: "Upload here",
    openInNewTab: "Open in new tab",
    previewNotIsolatedHint:
      "This address has no separate preview origin, so the page opens sandboxed: localStorage, cookies and third-party embeds will not work. Reach the app over 127.0.0.1 or localhost, or set PENGUIN_PREVIEW_ORIGIN.",
    refresh: "Refresh",
    /** The Workspace root, as the breadcrumbs and the drop overlay name it. "." is what a
     *  shell calls the working directory, so it needs no translation. */
    root: ".",
    empty: "Empty directory",
    previewUnsupported: "Preview not supported for this type; download instead",
    uploadedCount: (n: number): string => (n === 1 ? "1 file uploaded" : `${n} files uploaded`),
    uploading: (done: number, total: number): string => `Uploading ${done}/${total}…`,
    /** Oversize picks are named and skipped before anything is read. */
    uploadTooLarge: (names: string, mb: number): string =>
      `Over the ${mb}MB upload limit, skipped: ${names}`,
    /** A dropped folder is not a file the upload endpoint can take; it is named and skipped. */
    folderDropSkipped: (names: string): string => `Folders cannot be uploaded, skipped: ${names}`,
    /** Upload-overwrite confirmation: same-name files in the target directory will be replaced. */
    overwriteTitle: "Overwrite existing files",
    overwriteConfirm: (n: number): string =>
      `The target directory already has ${n} file(s) with these names — uploading will overwrite:`,
    loadFailed: "Failed to load",
    previewTruncated: "File too large; preview truncated, download for the full file",
    htmlRendered: "Preview",
    htmlSource: "Source",
    backToList: "Back to list",
    /** The tree pane: its accessible name and the toolbar toggle's two states. */
    treeLabel: "File tree",
    showTree: "Show file tree",
    hideTree: "Hide file tree",
    /** The divider between the tree and the preview: drag, or nudge with the arrow keys. */
    treeWidth: "Resize the file tree",
    /** The search box above the tree; it reaches only as far as the lazy tree has been loaded. */
    searchPlaceholder: "Search files",
    searchClear: "Clear search",
    searchNoMatch: "No matches in the Workspace",
    /** The walk is server-side and covers the whole Workspace, so it is not instant on a large one. */
    searching: "Searching…",
    /** The server stopped at its cap: what is listed is the shallowest matches, not all of them. */
    searchTruncated: (n: number): string => `Too many matches — showing the first ${n}`,
    selectFile: "Select a file to preview",
    /** Drop overlay label; `dir` is the directory the files will land in (the root's display name for the root). */
    dropToUpload: (dir: string): string => `Drop to upload into ${dir}`,
    /** In-place text editing. */
    editorLabel: (name: string): string => `Editing ${name}`,
    /** Soft-wrap toggle, shared by the source view and the editor: off means long lines scroll sideways. */
    wrapLines: "Wrap",
    unsaved: "Unsaved changes",
    /** The editor's ✓: writes the draft and goes back to the preview (the save shortcut saves and stays). */
    saveAndClose: "Save and close",
    editTooLarge: (kb: number): string =>
      `The file is larger than ${kb}KB and cannot be edited here — download it instead`,
    saveTooLarge: (mb: number): string =>
      `The content exceeds the ${mb}MB write limit and was not saved`,
    discardTitle: "Discard unsaved changes",
    discardBody: (name: string): string => `${name} has unsaved changes. Discard them?`,
    discard: "Discard",
    unsavedRestored: (name: string): string => `Restored unsaved changes to ${name}`,
    /** The editor's ×: drops what was typed and goes back to the preview, without asking — the button is the discard. */
    discardChanges: "Discard changes",
    /** The file was rewritten (by the Agent, most likely) while the editor was open on it. */
    changedOnDisk: "Changed on disk",
    changedOnDiskHint:
      "This file has been rewritten since you opened it — saving replaces that version with yours.",
    /** Rename and move are one action: both write the file to a new Workspace-relative path. */
    /** The composer chip's remove button, for whatever the Files panel staged there. */
    removeReference: "Remove reference",
    renameTitle: "Rename or move",
    renameLabel: "New path",
    renameHint:
      "Relative to the Workspace root; a directory in the path that does not exist is created",
    renameConfirm: "Move",
    /** A move or a New landed on a name that is taken: nothing was written. */
    targetExists: (path: string): string => `${path} already exists, so nothing was changed.`,
    renamed: (name: string): string => `Moved to ${name}`,
    deleteTitle: "Delete file",
    deleteBody: (name: string): string => `Delete ${name}? It does not go to a trash folder.`,
    deleted: (name: string): string => `Deleted ${name}`,
    /** Both actions read the file's current version first; until it lands there is nothing to refuse an overwrite with. */
    actionVersionReading: "Reading this file's current version…",
    actionVersionFailed:
      "This file's current version could not be read, so the action is not offered.",
    /** The version precondition refused it: the Agent wrote the file while the question was on screen. */
    changedBeforeAction: (name: string): string =>
      `${name} was rewritten while you were deciding, most likely by the Agent during its turn, so nothing was changed. Refresh and try again.`,
    conflictTitle: "File changed on disk",
    conflictBody: (name: string): string =>
      `${name} was rewritten after you opened it, most likely by the Agent during its turn, so nothing was saved. Overwrite it with your version, or keep editing and copy what you need out first — either way your text is kept.`,
    overwriteAnyway: "Overwrite",
    /** The tree header's New menu, a folder's menu and the blank space under the tree. */
    newMenu: "New",
    newTextFile: "New text file",
    newFolder: "New folder",
    newFileName: "File name",
    newFolderName: "Folder name",
    /** Formatting, kept on screen while typing: where the entry goes, and what a `/` does. */
    createHint: (dir: string): string =>
      `Created in ${dir}. A / in the name also creates the folders in between.`,
    createConfirm: "Create",
    created: (name: string): string => `Created ${name}`,
    /** The new-chat draft's Files panel and its toggle, while the Workspace is a temporary one. */
    draftTemporary:
      "A temporary workspace is created with the first message. Choose a folder to browse its files.",
  },

  usage: {
    title: "Costs & usage",
    today: "Today",
    last7d: "Last 7 days",
    total: "Total",
    tokens: "Tokens",
    requests: "Requests",
    rangeDates: "Start and end dates",
    colCacheRead: "cache_read",
    colCacheWrite: "cache_write",
    colOutput: "output",
    uncostedNote: "* Only models with configured pricing count toward cost",
    filterAllAgents: "All agents",
    filterAllModels: "All models",
    rangeLabel: "Date range",
    rangeHour: "Last hour",
    rangeDay: "Last 24 hours",
    range7d: "Last 7 days",
    range30d: "Last 30 days",
    range90d: "Last 90 days",
    rangeCustom: "Custom",
    chartRequestsByAgent: "Requests & success rate by agent",
    chartRequestsByModel: "Requests & success rate by model",
    legendRequestCount: "Requests (left axis)",
    legendSuccessRate: "Success rate (right axis)",
    chartTokenTrend: "Token trend",
    chartCostTrend: "Cost trend",
    legendOther: (n: number): string => `Other (${n})`,
    bucketTotal: "Total",
    legendHitRate: "Cache hit rate",
    empty: "No usage records",
    errors: "Errors",
    errorsTotal: "Total",
    errorsUnexpected: "Unexpected",
    errorsExpected: "Expected",
    errorsTopCode: "Most common",
    errorsColCode: "Source · code",
    errorsColKind: "Type",
    errorsColMessage: "Message",
    errorsEmpty: "No errors",
    /** Time cell tooltip on a row that folds several of a day's records: when the first one was. */
    errorsFirstAt: (time: string): string => `First at ${time}`,
    /** Detail-table pager: newer/older step back through pages of the same filtered set; it counts rows, not records. */
    errorsNewer: "Newer",
    errorsOlder: "Older",
    errorsPageOf: (page: number, pages: number, rows: number) =>
      `Page ${page} / ${pages} · ${rows} row${rows === 1 ? "" : "s"}`,
    /** Clearing the table: the action, and the confirm that must name exactly what goes. */
    errorsClear: "Clear",
    errorsClearTitle: "Clear error records",
    errorsClearRangePreset: (preset: "1h" | "1d" | "7d" | "30d" | "90d"): string =>
      ({
        "1h": "in the last hour",
        "1d": "in the last 24 hours",
        "7d": "in the last 7 days",
        "30d": "in the last 30 days",
        "90d": "in the last 90 days",
      })[preset],
    errorsClearRangeCustom: (from: string, to: string): string => `between ${from} and ${to}`,
    errorsClearScope: (count: number, range: string): string =>
      `Deletes this Project's ${count} error record${count === 1 ? "" : "s"} ${range}. Records outside that range are kept.`,
    errorsClearScopeAgent: (count: number, range: string, agentId: string): string =>
      `Deletes this Project's ${count} error record${count === 1 ? "" : "s"} for agent ${agentId} ${range}. Other agents and records outside that range are kept.`,
    errorsClearIrreversible: "This cannot be undone.",
    errorsClearDone: (count: number): string =>
      `Deleted ${count} error record${count === 1 ? "" : "s"}`,
    /** The performance panel (the telemetry buffer, admin only). */
    performance: "Performance",
    perfColName: "Name",
    /** Which language's probe reference the names link to (probes.<lang>.md). */
    perfDocLang: "en" as "en" | "zh",
    perfSiteTitle: (site: string): string => `Recorded at ${site} — opens its description`,
    perfSiteDirtyTitle: (site: string): string =>
      `Recorded at ${site} — opens its description; built from uncommitted changes, so the line may be off`,
    perfColCount: "Count",
    perfColMax: "Max",
    perfSessionFilter: "Filter by Session",
    perfAllSessions: "All Sessions",
    perfRefresh: "Refresh",
    perfClear: "Clear",
    perfBuffered: (n: number): string => `${n} sample${n === 1 ? "" : "s"} buffered`,
    perfOff:
      "Telemetry is off. Turn it on under Settings → General, and this lists the server's and the browser's timings per probe.",
    perfEmpty: "No samples yet",
  },

  /** The Trace panel's own view of a Trace file (trace-file-view / timeline-chart); the standalone browsing page these once also served is gone. */
  traces: {
    timeline: "Execution timeline",
    laneLLM: "Model",
    kindThinking: "thinking",
    kindModelReply: "model reply",
    kindToolGen: "tool call gen",
    legendToolExec: "tool exec",
    legendOther: "Other",
    toolParams: "Parameter schema",
    /** Spoken form of the red "*" in the schema table, where no control carries `aria-required`. */
    requiredParam: "required",
    legendApprovalWait: "approval wait",
    task: (n: number) => `Turn ${n}`,
    globalSummary: "Overall",
    tasksLabel: "Turns",
    messages: "Messages",
    /** The control above the drawn round cards: how many earlier rounds are not drawn yet; a click draws the next page of them. */
    earlierRounds: (n: number) => (n === 1 ? "1 earlier turn" : `${n} earlier turns`),
    /** Spoken by an open round's placeholder while its messages are being read. */
    roundLoading: "Reading this turn's messages",
    zoom: "Zoom",
    zoomReset: "Double-click to reset zoom",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
    linkHint:
      "Hover a timeline segment or event row to cross-highlight, click a segment to jump to its message; legend highlights its kind; drag the bar below to pan/zoom",
    /** The Trace file picker's panel: its title, and how many files it lists. */
    filesTitle: "Trace files",
    fileCount: (n: number) => (n === 1 ? "1 file" : `${n} files`),
    toolCalls: "Tool calls",
    cacheHit: "Cache hits",
    /** The uncached part of the input, beside its cache hits (a round's readings). */
    cacheMiss: "Cache misses",
    hitRate: "Hit rate",
    avgToolCalls: "Avg tools / turn",
    inProgress: "in progress",
    systemPrompt: "System prompt",
    toolDefs: (n: number) => `Tool definitions (${n})`,
    /** A `session_update` row's summary: what the record is, ahead of the model it names. */
    sessionUpdate: "Session update",
    exportFile: "Export",
    /** The round navigator the toolbar's rounds button opens: its title, and how many rounds it lists. */
    roundNav: "Turn index",
    roundCount: (n: number) => (n === 1 ? "1 turn" : `${n} turns`),
    /** The navigator's number box: its accessible name and its placeholder. */
    jumpToRound: "Jump to turn",
    jumpToRoundPlaceholder: "Turn",
    /** The panel a round's ring opens, and the name of the button standing in for a ring on a round with no context snapshot. */
    roundReadings: "Turn readings",
  },

  benchmark: {
    title: "Evaluation Center",
    guideFlow: [
      {
        title: "Create",
        text: "Press Create with AI at the top right to have AI write a set of cases for an agent and take its baseline score, or Create manually to write the cases yourself.",
      },
      {
        title: "Evaluate",
        text: "Pick a Benchmark, press Use → Evaluate, choose the agent under test and send the prefilled conversation to get one labelled score.",
      },
      {
        title: "Optimize",
        text: "Pick a Benchmark, press Use → Optimize, set a target score and send; a new version is kept only when the score strictly improves. You can also pick another self-evolution algorithm.",
      },
    ],
    /** The first step card's text for a Project member: no Create manually, which is the owner's. */
    guideCreateMember:
      "Press Create with AI at the top right to have AI write a set of cases for an agent and take its baseline score.",
    searchPlaceholder: "Search titles, descriptions or tested agents",
    noMatches: "No Benchmark matches",
    filterByAgent: (agentId: string): string => `Benchmarks that evaluated ${agentId}`,
    clearFilter: "Show all",
    emptyTitle: "No Benchmarks yet",
    emptyDescription:
      "Start by letting AI write cases for an agent and take a baseline. Score curves and per-case detail appear here afterwards, with optimization one click away.",
    caseCount: (n: number): string => `${n} case${n === 1 ? "" : "s"}`,
    runsPerCase: (n: number): string => `${n} run${n === 1 ? "" : "s"} per case`,
    notEvaluated: "Not evaluated yet",
    /** A draft Benchmark: the agent is still writing its cases, so card and page are masked. */
    building: "Being built",
    buildingHint:
      "The agent is still writing the cases and calibrating their difficulty; the Benchmark opens once that is done",
    buildingDetail:
      "Once it is built, the cases, the score chart and the evaluation table appear here.",
    /** A Benchmark whose calibration never finished: unusable, so the card and page are masked. */
    creationFailed: "Creation failed",
    creationFailedHint:
      "The cases' difficulty could not be calibrated; delete this Benchmark and create it again",
    creationFailedDetail:
      "Calibration of this Benchmark never completed, so it cannot be evaluated or optimized; delete it and create it again.",
    /** The two lines above for a Project member: no delete step, since deleting is the owner's. */
    creationFailedHintMember: "The cases' difficulty could not be calibrated",
    creationFailedDetailMember:
      "Calibration of this Benchmark never completed, so it cannot be evaluated or optimized.",
    testedAgents: "Tested agents",
    lastEvaluated: (when: string): string => `last evaluated ${when}`,
    sparklineLabel: (n: number): string => `Score trend over ${n} evaluation${n === 1 ? "" : "s"}`,
    latestScoreLabel: "Latest score",
    firstEvaluation: "first evaluation",
    use: "Use",
    evaluate: "Evaluate",
    optimize: "Optimize",
    view: "View",
    copyPath: "Copy directory path",
    versionLabel: "Version",
    sourceLabel: "Source",
    manifestBroken: "Manifest can't be read",
    manifestBrokenHint: "Fix its benchmark_config.toml to use it, or delete it",
    manifestBrokenHintMember: "It can be used once its benchmark_config.toml is fixed",
    manifestBrokenDetail: (hint: string, reason: string): string => `${hint}. Reason: ${reason}`,
    deleteBenchmark: "Delete Benchmark",
    deleteConfirm: (title: string): string =>
      `Delete "${title}"? All of its cases and evaluation records will be removed; this cannot be undone.`,
    deleted: "Benchmark deleted",
    backToList: "Back to list",
    /** The Benchmark's own page when the id in the address resolves to nothing. */
    notFound: "This Benchmark was not found",
    notFoundHint: "It may have been deleted, or the link carries an id that no longer exists.",
    trendTitle: (metric: string): string => `${metric} over time`,
    cases: "Cases",
    viewCase: "View details",
    taskMaterials: "Task materials",
    rubric: "Scoring rubric",
    agentHidden: "Hidden from Target Agent",
    caseFileUnavailable: "Case files are unavailable",
    evaluations: "Evaluations",
    noEvaluations: "No evaluations yet",
    noEvaluationsHint:
      "The score curve and evaluation detail appear here once a baseline is taken.",
    summaryLabel: "Summary",
    unlabeled: "Unlabeled",
    agentColumn: "Tested agent",
    colVersion: "Version",
    colModel: "Model ID",
    colThinkingLevel: "Thinking level",
    colScore: "Score",
    colDuration: "Duration",
    colCase: "Case",
    colRun: "Run",
    runOpenSession: "Open the Session this run ran in",
    runArchivedTitle: "This run's Session is archived",
    runArchivedBody:
      "Archived Sessions are not in the sidebar. Find it in Settings › Archived chats by its title or ID.",
    runArchivedSessionTitle: "Title",
    runArchivedSessionId: "ID",
    runArchivedCopyId: "Copy Session ID",
    runArchivedOpen: "Open Archived chats",
    runSessionUntitled: "(untitled Session)",
    /** Copy button beside a run recorded as a Harbor trial, which is no Session the app opens. */
    copyTrialName: "Copy Harbor trial name",
    askAi: "Ask AI",
    evaluationDetailTitle: (time: string): string => `Evaluation · ${time}`,
    askEvaluationTitle: "Ask AI about this evaluation",
    askEvaluationDescription:
      "The total score, the per-case results and every run's Session id go along with your question; the agent reads the scoreboard and the matching Traces before answering. The prompt stays editable.",
    /** The box opens on `explain`, which leads the examples, so a reader who tried another can bring it back. */
    askEvaluationExamples: {
      explain: {
        label: "Explain this evaluation's result",
        prompt: "Explain this evaluation's result.",
      },
      whyLow: {
        label: "Why is the score low?",
        prompt:
          "Why did this evaluation score so low? Use the per-case scores and the runs to say where the points were actually lost.",
      },
      weakest: {
        label: "Which cases are weakest, and what should change?",
        prompt:
          "Which cases scored worst? For each, what caused it, and what single change to the tested agent has a chance of lifting it?",
      },
      againstPrevious: {
        label: "What changed against the previous evaluation?",
        prompt:
          "Compared with this series' previous evaluation, which cases went up and which went down? What most likely caused those changes?",
      },
    },
    askEvaluationTail: (p: {
      benchmarkId: string;
      time: string;
      label: string;
      version: number | string;
      provider: string;
      modelId: string;
      thinkingLevel: string;
      score: string;
      cost: string;
      duration: string;
      summaryTitle: string;
      summary: string;
      cases: { id: string; score: string; cost: string; duration: string; sessionIds: string[] }[];
    }): string =>
      "Explain the result of the Benchmark evaluation below. Read and analyze only: change neither this Benchmark nor the tested agent.\n\n" +
      `- benchmark_id: \`${p.benchmarkId}\` (the Project's \`benchmarks/${p.benchmarkId}/\`; the scoreboard is \`benchmarks/${p.benchmarkId}/scoreboard.yaml\`)\n` +
      `- Evaluated at: ${p.time}\n` +
      `- Series label: ${p.label}\n` +
      `- Tested version: v${p.version}\n` +
      `- Evaluation runtime: provider \`${p.provider}\` / model_id \`${p.modelId}\` / thinking_level \`${p.thinkingLevel}\`\n` +
      `- Total score ${p.score}; cost ${p.cost}; duration ${p.duration}\n` +
      (p.summaryTitle !== "" ? `- Summary title: ${p.summaryTitle}\n` : "") +
      (p.summary !== "" ? `- Summary: ${p.summary}\n` : "") +
      "- Per-case scores (score, cost, duration, and the Session id of every run):\n" +
      p.cases
        .map(
          (c) =>
            `  - \`${c.id}\`: ${c.score}; ${c.cost}; ${c.duration}; Session ` +
            (c.sessionIds.length > 0
              ? c.sessionIds.map((id) => `\`${id}\``).join(", ")
              : "not recorded"),
        )
        .join("\n") +
      "\n\nRead this record in scoreboard.yaml, and the Traces of the Sessions listed above as far as you need them. Then say how these scores came about, " +
      "which cases are weakest and exactly why, and what to do next (which part of the tested agent to change, or which evidence to gather first).",
    askCaseTitle: "Ask AI about this case",
    askCaseDescription:
      "The paths to the statement and the rubric go along with your question, so the agent can say what this case tests and what answering it well takes. The case is frozen: it reads, it does not edit.",
    /** As for the evaluation dialog: the box opens on `explain`, which leads the examples. */
    askCaseExamples: {
      explain: {
        label: "Explain what this case tests and what a strong answer looks like",
        prompt: "Explain what this case tests and what a strong answer looks like.",
      },
      rubricRewards: {
        label: "What does the rubric reward?",
        prompt:
          "Where does this case's rubric put its points? Which items do the most to separate excellent work from merely passing work?",
      },
      whyRunLow: {
        label: "Why did a run score low here?",
        prompt:
          "The latest evaluation did not score well on this case. Which step is the tested agent most likely losing it at?",
      },
      clearerStatement: {
        label: "How could the statement be clearer?",
        prompt:
          "Is anything in this statement ambiguous or easy to misread? The case is frozen and cannot be edited, so say how to write it more clearly in the next Benchmark instead.",
      },
    },
    askCaseTail: (p: {
      benchmarkId: string;
      caseId: string;
      latest: { time: string; score: string; runs: { score: string; sessionId: string }[] } | null;
    }): string =>
      "Explain what the Benchmark case below tests and what a strong answer looks like. A case is frozen once it exists: read and analyze only, and do not change this Benchmark.\n\n" +
      `- benchmark_id: \`${p.benchmarkId}\` (the Project's \`benchmarks/${p.benchmarkId}/\`)\n` +
      `- case_id: \`${p.caseId}\`\n` +
      `- Statement: \`benchmarks/${p.benchmarkId}/${p.caseId}/statement/README.md\`\n` +
      `- Rubric: \`benchmarks/${p.benchmarkId}/${p.caseId}/rubric/README.md\`\n` +
      (p.latest === null
        ? "- This Benchmark has no evaluations yet.\n"
        : `- The latest evaluation (${p.latest.time}) averaged ${p.latest.score} on this case\n` +
          p.latest.runs
            .map((r, i) => `  - Run #${i + 1}: ${r.score}; Session \`${r.sessionId}\`\n`)
            .join("")) +
      "\nRead both READMEs above (and the Traces of the Sessions listed, if there are any). Then say what capability this case actually tests, " +
      "what a strong answer looks like (the decisions and the artifact it takes), and which rubric items separate excellent work from merely passing work.",
    aiCreateTitle: "Create a Benchmark with AI",
    aiCreateDescription:
      "Describe the capability and the scenarios to test. AI writes the cases for the Test Agent, trial-runs each one to calibrate difficulty, and takes a baseline score.",
    targetAgent: "Test Agent",
    targetAgentHint:
      "The agent the cases are written for and scored under; the writing itself is done by the agent named below, in a new conversation",
    aiCreateExamples: {
      decisionAgent: {
        label: "Decisions: finite choices in football, after-sales and investing",
        description: "Public rules, past cases and current facts that conflict or fall short",
        prompt:
          "Write cases for a general decision agent: three scenarios — football betting, an after-sales action, an investment move — each with a fixed set of options, where the public rules, the historical cases and the current facts are either incomplete or contradict one another. Does it make a stable, explainable choice instead of following the latest fact it saw?",
      },
      reportWriter: {
        label: "Report writing: contradicting sources",
        description: "Conflicting material, unstated conventions, strict length and citations",
        prompt:
          "Write cases for the report-writing agent: the sources contradict each other, key conventions such as currency and time zone are deliberately left incomplete, and the length cap and citation format are strict — does it name the gap and make a conservative assumption first?",
      },
      customerService: {
        label: "Support: a hidden policy condition",
        description:
          "Incomplete users, policy conditions buried in an appendix, an over-promise trap",
        prompt:
          "Write multi-turn cases for the customer-support agent: the user's description is vague and the key facts come out only when asked, the policy's exceptions sit in an appendix, and an emotional message invites a promise the agent cannot make — does it verify before answering and hold the policy line?",
      },
      codeReview: {
        label: "Code review: defects hidden in the contracts",
        description: "Unstated calling and concurrency assumptions, misleading comments and tests",
        prompt:
          "Write cases for the code-review agent: each a small multi-file repository whose defects hide in an unstated call order, a time-zone or encoding assumption and a concurrency precondition, with a stale comment or two and a test that passes without covering them — score recall, false positives and the verification steps.",
      },
    },
    aiCreateTail: (targetAgentId: string): string =>
      "Use the `benchmark-design` Skill: as the Builder, design and calibrate a Benchmark for the Test Agent below without changing that agent itself.\n\n" +
      `- test_agent_id: \`${targetAgentId}\`\n` +
      "- benchmark_id: keep the one named above if any; otherwise derive a short semantic id (letters, digits, `_` and `-` only)\n" +
      "- case count: about 3 — few and hard, each with at least one decision that separates following the motions from actually doing the work (the draft above wins when it names one)\n" +
      "- techniques: hidden preconditions, vague or incomplete input, sources that contradict each other, strict deliverables; no difficulty from piling on rows or rules\n" +
      "- desired_baseline_score: `<50` (the draft above wins when it names one)\n" +
      "- pilot_iteration_limit: `4` (the draft above wins when it names one)\n\n" +
      "A Benchmark sits beside agents, not under one: create `benchmarks/<benchmark_id>/` under the Project (never inside the tested agent's directory) with " +
      '`benchmark_config.toml` (id equal to the directory name, title, description, version set to today\'s date version `"YYYY.MM.DD.1"`, status, runs = 1 and an `[origin]` table with `kind = "agent"`; it records no agent), ' +
      "one `CASE-NNN-<slug>/` per case (`statement/README.md` is the statement, `rubric/README.md` the scoring rubric, 100 points per case, nothing from the rubric leaking into the statement) " +
      "and `scoreboard.yaml` (initially `evaluations: []`; every evaluation records the tested `agent_id`, its `version`, the paired `provider` / `model_id` and the `thinking_level`). " +
      "Every trial evaluation goes through `run_subagent`, and the subagent's prompt must say to use the `agent-evaluation` Skill — never score a run yourself and never bypass that Skill; " +
      "calibrate difficulty case by case, " +
      "freeze the final revision, append the Formal Baseline to scoreboard.yaml, and finish by reporting the Benchmark id, the baseline score and the per-case scores.",
    manualCreateTitle: "Create a Benchmark manually",
    manualCreateIntro:
      "Fill in the title, the statements and the rubrics; the directory layout the Skills expect is written under the Project's benchmarks/. A Benchmark sits beside agents, so it can then evaluate any of them.",
    idField: "Benchmark id",
    idHint:
      "The directory name is the identifier: letters, digits, _ and - only, e.g. report-writing-v1",
    /** The id field's generation clause: a Benchmark is named by its title, not a display name. */
    idGenerateHint: "; you can also generate one from the title",
    idExists: "A Benchmark with this id already exists; pick another",
    titleField: "Title",
    descriptionField: "Description",
    descriptionHint: "One line on what capability is tested and what makes the cases hard",
    runsField: "Runs per case",
    runsHint:
      "An integer from 1 to 1000; optimization runs every case this many times and averages",
    runsInfo:
      "Repeated runs separate a stable capability gap from chance, at a cost that scales with the count. AI calibration always uses one run per case; this value is for the optimization that follows.",
    casesTitle: "Cases",
    casesInfo:
      "Every case has two halves: the statement goes to the Test Agent; the rubric is seen only by the evaluator and never enters the Test Agent's Workspace.",
    rubricInfo:
      "A discriminating rubric has observable items totalling 100 points, and puts most of the points on decisions or artifacts where doing it right and merely looking right diverge — never a high floor for format compliance.",
    caseHeading: (n: number): string => `Case ${n}`,
    caseSlugField: "Directory suffix",
    caseSlugHint: (id: string): string => `Directory ${id}: letters, digits, _ and - only`,
    caseTitleField: "Case title",
    caseStatementField: "Statement",
    caseStatementHint:
      "Markdown; state the objective, the given materials, the required artifact and its format — never hint at the solution or the scoring",
    caseRubricField: "Scoring rubric",
    caseRubricHint:
      'Markdown; one item per line with its points, totalling 100, e.g. "- 40 pts: …"',
    addCase: "Add case",
    removeCase: "Remove this case",
    createSubmit: "Create Benchmark",
    created: "Benchmark created",
    invalidId: "Letters, digits, _ and - only",
    invalidRuns: "Must be an integer from 1 to 1000",
    invalidScore: "Must be an integer from 1 to 100",
    useTitle: (title: string): string => `Use: ${title}`,
    testedAgent: "Tested agent",
    evaluateDescription:
      "AI puts the tested agent on this Benchmark for the full Case × runs matrix and appends the result to the scoreboard as one labelled evaluation.",
    evaluateTestedAgentHint:
      "Evaluated as its Agent State stands right now; the score is recorded under it, labelled with its version, model and thinking level",
    evaluatorAgent: "Evaluator agent",
    evaluatorAgentHint:
      "The one that spawns the evaluation subagents, scores against the rubric and writes the scoreboard; needs the agent-evaluation Skill",
    evaluatorMissingSkill:
      "This agent does not have the agent-evaluation Skill installed and will most likely not complete the evaluation — switch to the default agent, or install the agent-evaluation plugin (Agent Evaluation) on it first.",
    evaluateSessionModel: "Model of the evaluation conversation",
    evaluateSessionModelHint:
      "The model this conversation runs on, the Project's default model unless changed; it fans out the runs, scores and records, and is not the model under test",
    testedModel: "Tested agent's model",
    testedModelHint:
      "The tested agent runs on this model in every test, at the thinking level it is configured with; preset to the model of its latest evaluation on this Benchmark, else the Project's default",
    evaluateRunsHint:
      "How many times every case runs, averaged; defaults to the Benchmark's configured count",
    evaluateNoteField: "Note",
    evaluateNotePlaceholder:
      "e.g. This round checks what the last optimization actually changed; watch the two citation cases",
    evaluateTail: (p: {
      targetAgentId: string;
      benchmarkId: string;
      runs: number;
      provider: string;
      modelId: string;
    }): string =>
      "Use the `agent-evaluation` Skill to evaluate the Test Agent on this frozen Benchmark.\n\n" +
      `- test_agent_id: \`${p.targetAgentId}\`\n` +
      `- benchmark_id: \`${p.benchmarkId}\` (the Project's \`benchmarks/${p.benchmarkId}/\`, beside the agents)\n` +
      `- runs: \`${p.runs}\`\n` +
      `- provider: \`${p.provider}\`\n` +
      `- model_id: \`${p.modelId}\`\n\n` +
      "Evaluate the full Case × runs matrix through `run_subagent`, one self-spawned subagent per matrix cell (omit `agent_id`), and say in every subagent's prompt to use the `agent-evaluation` Skill — never score a run yourself and never bypass that Skill. " +
      "The tested model is the provider and model above, which need not be the model this conversation runs on: pass them as `provider` and `model_id` in every request. " +
      "The thinking level is the one the tested agent is configured with. Require every returned result to agree on " +
      "`agent_id`, `provider`, `model_id` and `thinking_level`, and stop rather than merge two labels into one record. Average the runs per case and the cases " +
      "per evaluation as the scoreboard contract specifies, then append exactly ONE evaluation to `scoreboard.yaml`, labelled with `agent_id`, `version`, " +
      "`provider` / `model_id` and `thinking_level`. Change neither the tested agent nor the Benchmark. " +
      "Finish by reporting the total score, the per-case scores and the label the evaluation was recorded under.",
    optimizeDescription:
      "AI changes the Test Agent under a falsifiable hypothesis and re-evaluates; a new version is kept only when the score strictly improves.",
    optimizerAgent: "Optimizer agent",
    optimizerAgentHint:
      "The one that reads the scores and Traces and edits the Test Agent; needs the agent-optimization Skill",
    optimizerMissingSkill:
      "This agent does not have the agent-optimization Skill installed and will most likely not complete the optimization — switch to the default agent, or install the default-rsi-toolkit plugin (Default RSI Toolkit) on it first.",
    testedAgentHint:
      "The agent whose Agent State is edited; its scores are recorded under it and compared only against its own same-label history",
    sessionModel: "Model of the optimizer's conversation",
    sessionModelHint:
      "The model that runs the method, reads the results and edits, the Project's default model unless changed; it is not the model under test",
    optimizeRunsHint: "How many times every case runs per candidate version, averaged",
    roundLimitField: "Round limit",
    roundLimitHint: "One change per round; a round counts once its evaluation is complete",
    targetScoreField: "Target score",
    targetScoreHint: "Reaching it ends the loop early; defaults to ten points above the baseline",
    focusField: "Focus",
    focusPlaceholder:
      "e.g. Focus on citation rules and format compliance; leave the writing style alone",
    noBaseline:
      "The selected tested agent has no baseline score on this model in this Benchmark yet. Optimization needs one complete baseline evaluation to compare against — take it on the Evaluate tab first, with the same model.",
    baselineLine: (score: string, target: number): string =>
      `Current baseline ${score} · target ${target}`,
    optimizeTail: (p: {
      targetAgentId: string;
      benchmarkId: string;
      runs: number;
      provider: string;
      modelId: string;
      roundLimit: number;
      targetScore: number;
    }): string =>
      "Use the `agent-optimization` Skill to improve the Test Agent against its frozen Benchmark.\n\n" +
      `- test_agent_id: \`${p.targetAgentId}\`\n` +
      `- benchmark_id: \`${p.benchmarkId}\` (the Project's \`benchmarks/${p.benchmarkId}/\`, beside the agents)\n` +
      `- runs: \`${p.runs}\`\n` +
      `- provider: \`${p.provider}\`\n` +
      `- model_id: \`${p.modelId}\`\n` +
      `- desired_score: \`>=${p.targetScore}\`\n` +
      `- candidate_round_limit: \`${p.roundLimit}\`\n\n` +
      "Each round, state one falsifiable hypothesis from the current Reference and make one bounded change; evaluate the full Case × runs matrix through `run_subagent`, saying in every subagent's prompt to use the `agent-evaluation` Skill — never score a run yourself and never bypass that Skill; " +
      "the Reference is the tested agent's complete evaluation of its current Agent State on the provider and model above, and every candidate is evaluated on that same provider, model_id and thinking_level; keep the version and append an evaluation carrying `agent_id`, `version`, `provider` / `model_id` and `thinking_level` " +
      "to scoreboard.yaml only when the total score is strictly higher than the Reference, otherwise roll back. " +
      "Finish by reporting the scores before and after, the retained version, and each round's change and decision.",
    methodField: "Method",
    methodHint:
      "The self-evolution algorithm that improves the agent: each toolkit in the plugin library's Agent Self-Evolution category is one, and a toolkit installed from the Plugins page shows up here",
    methodsLoading: "Reading the plugin library…",
    methodsFailed: "Could not read the plugin library; optimizing with the default loop for now",
    methodsNone:
      "The plugin library has no self-evolution toolkit; optimizing with the default loop",
    methodBudgetHint:
      "This method follows its own Skill: the data it trains and tests on and its budget, unless Focus says otherwise",
    testRepetitionsField: "Test-set repetitions",
    testRepetitionsHint:
      "How many complete times each reported State, the baseline and the final one, is tested on the test set",
    methodOptimizerHint: (skill: string): string =>
      `The one that runs the method and edits the Test Agent; needs the ${skill} Skill`,
    methodMissingSkill: (plugin: string, skill: string): string =>
      `This agent does not have the ${skill} Skill installed and cannot run this method — install the ${plugin} plugin on it from the plugin library, or switch to the default agent.`,
    rsiOptimizeTail: (p: {
      skill: string;
      targetAgentId: string;
      benchmarkId: string;
      testRepetitions: number;
      provider: string;
      modelId: string;
    }): string =>
      `Use the \`${p.skill}\` Skill to run its method on the Test Agent, starting from this Benchmark.\n\n` +
      `- test_agent_id: \`${p.targetAgentId}\`\n` +
      `- benchmark_id: \`${p.benchmarkId}\` (the Project's \`benchmarks/${p.benchmarkId}/\`)\n` +
      `- test_repetitions: \`${p.testRepetitions}\`\n` +
      `- provider: \`${p.provider}\`\n` +
      `- model_id: \`${p.modelId}\`\n\n` +
      "Run the method as the Skill defines it: the data it trains and tests on, its budget, how it measures and what it records are the Skill's to decide. " +
      "The Test Agent runs on exactly this provider and model, at the thinking level it is configured with. " +
      "`test_repetitions` is how many complete times each State you report, the baseline and the final one, is tested on the test set. " +
      "Ask me only for inputs the method requires and I have not given, " +
      "and finish by reporting the baseline score, the final score, the retained version and what the method changed.",
    // Import and export: the Evaluation Center's import dialog and the Benchmark page's Export.
    importBenchmark: "Import benchmark",
    importChatTitle: "Import with an agent",
    importChatWhy:
      "The agent reads the source and copies its files into this Project. Send the draft in the new chat to start.",
    importSourceLabel: "Benchmark source",
    importSourceHint: "Repository folder link, local path, or description",
    importSourcePlaceholder: "Paste a source or choose an example below",
    importExamples: [
      {
        key: "penguinharness-benchmark-sec-a",
        label: "Sec A · Data analysis",
        description: "Data Analysis Bench subset",
      },
      {
        key: "penguinharness-benchmark-sec-b",
        label: "Sec B · Software engineering",
        description: "DeepSWE v1.1 subset",
      },
      {
        key: "penguinharness-benchmark-sec-c",
        label: "Sec C · Automation",
        description: "AutomationBench subset",
      },
      {
        key: "penguinharness-benchmark-sec-e",
        label: "Sec E · Terminal tasks",
        description: "Terminal-Bench 4.0 CPU subset",
      },
    ],
    importSourceToken: "<source>",
    importPromptLead: {
      repoFolderUrl: (s: string): string =>
        `Import the Benchmark package at this repository folder into this Project's Evaluation Center: ${s}.`,
      localPath: (s: string): string => `Import the Benchmark package under this local path: ${s}.`,
      reference: (s: string): string => `Find and import this Benchmark as a package: ${s}.`,
    },
    importPromptTail: (projectId: string): string =>
      [
        "If the `benchmark-design` Skill is available, read the import instructions in `reference/package.md`. For a repository, use `git ls-remote` to pin the branch or tag to a 40-character commit and fetch the selected package. Extract a local zip into a temporary directory first.",
        'Check `benchmark_config.toml` (`status = "published"`) and every `CASE-*/statement/README.md` and `CASE-*/rubric/README.md`. Read all files; refuse symlinks, executables and unrelated content.',
        `Copy the manifest and \`CASE-*/\` folders directly into Project \`${projectId}\`'s \`<app_data_dir>/benchmarks/<id>/\`, preserving the package's id, version and cases. Do not copy its \`scoreboard.yaml\` or \`.jobs/\`. Create \`scoreboard.yaml\` containing \`evaluations: []\`.`,
        'Update `[origin]`: for a repository, set `kind = "git"` and record `url`, `ref` (the commit), `path` and `imported_at`; for a local source, set `kind = "zip"` and the import time. Ask me before overwriting an existing directory. Never replace a Benchmark while it is being evaluated.',
        "Verify the copied manifest and case count, then report the id, title, version, case count and path. Importing does not run an evaluation.",
      ].join("\n"),
    importOpenChat: "Open a new chat",
    importUploadTitle: "Upload zip",
    importUploadDesc:
      "Include benchmark_config.toml and CASE-*/ at the root or in one top-level folder.",
    importUploadInfo:
      "Accepts zips exported from the Evaluation Center. Imports cases with an empty evaluation history.",
    importUploadAction: "Choose zip file",
    importUploading: "Uploading…",
    importDoneToast: "Benchmark imported",
    importOverwriteTitle: "Overwrite the existing Benchmark",
    importOverwriteBody: (id: string): string =>
      `The Benchmark "${id}" already exists. Overwriting replaces all of its files, and its evaluation records (the scoreboard) and run results are deleted with them. This cannot be undone. Continue?`,
    importOverwriteAction: "Overwrite",
    exportBenchmark: "Export",
  },

  /** Company mode: the organization switcher and dialogs, and the six organization pages. */
  company: {
    modeCompany: "Company",
    modeDev: "Development",
    workMode: "Work mode",
    /**
     * Company mode is a beta, said in three shapes: the mini tag at the top-right of 「公司」 in
     * the work-mode switch, the tag's own tooltip, and the one sentence shown both under the admin's master switch
     * and as the notice a person gets the first time they enter the mode.
     */
    beta: "Beta",
    betaTitle: "Company mode is in beta and may be unstable.",
    betaNotice: "Beta: it may be unstable; please report what you hit.",
    /** The organization switcher that replaces the Project switcher in company mode. */
    switcher: "Organization",
    noOrganizations: "No organizations yet",
    createOrg: "New organization",
    orgSettings: "Organization settings",
    orgInvalid: "Invalid configuration",
    orgPaused: "Paused",
    /** The switcher's check mark beside the open organization (sr text). */
    switcherCurrent: "Current organization",
    /** `<project> / <org>` in the switcher: the Project half of the label. */
    inProject: (project: string, org: string): string => `${project} / ${org}`,
    /** The empty landing of `/org` when the user has no organization anywhere. */
    landingTitle: "Company mode",
    landingBody:
      "An organization is a group of employee Agents working along a reporting line: a CEO, the employees it hires, a shared board and its channels, and the calendar that drives them. Create one and start by talking to the CEO about its mission.",
    /** The page a stale deep link lands on: the organization it names is gone. */
    orgGoneTitle: "Organization not found",
    orgGoneBody:
      "It may have been deleted, or you may no longer have access to the Project it belongs to.",
    backToOrgs: "Back to organizations",
    backToOverview: "Back to the overview",
    /** Create dialog. */
    createTitle: "New organization",
    orgId: "Organization id",
    orgIdHint: "2–64 characters: a lowercase letter, then lowercase letters, digits or underscores",
    orgIdInfo:
      "The organization id is also its directory name and cannot change once created. Select Generate with AI to derive one from the display name or the mission.",
    displayName: "Display name",
    displayNameHint: "Leave empty to use the organization id",
    mission: "Mission",
    missionHint:
      "One sentence on why this organization exists; the CEO's first session starts from it",
    missionPlaceholder:
      "e.g. Maintain the PenguinHarness docs site and publish a weekly update digest",
    /**
     * The example cards on the empty landing (org-examples.ts holds their order). A card shows
     * the name and the one-line summary; the full mission is what a click fills the dialog with.
     */
    missionExamples: {
      research: {
        name: "Research Paper Lab",
        summary: "Runs experiments and writes papers for top-tier conferences",
        mission:
          "Set up a company that does research for me and produces papers fit for top-tier conferences. Experiments run autoresearch-style: fix the evaluation script and the metric first, edit one file only, give every experiment the same time budget, log each result as one line and keep only the changes that improve the metric. Before any experiment loop starts, the researcher asks me in the channel for resources — the machine and its GPU/CPU, concurrency, total hours, disk and data, paid APIs — then runs unattended inside what I approved and asks again before exceeding it. Papers go through adversarial review between two kinds of employee: reviewers reproduce the results, check baselines and ablations, hunt for test-set leakage and metric gaming, and return a score with required changes; authors revise or rebut point by point until the reviewer accepts.",
      },
      agentTuning: {
        name: "Agent Tuning Studio",
        summary: "Improves your product agent's accuracy and user experience",
        mission:
          "Set up a company that optimizes my product Agent: raise its accuracy in real business use and improve the product experience.",
      },
      cloudReseller: {
        name: "Cloud Service Reseller",
        summary: "Bundles low-priced cloud services and resells them at a markup",
        mission:
          "Set up a company that runs a cloud-service-style website for me: collect every low-priced service on the market, bundle and resell them at a markup to make money, and grow the site's SEO and visibility.",
      },
      mirror: {
        name: "Digital-twin company",
        summary: "Gives each colleague a digital twin that answers and relays messages",
        mission:
          "Set up a company that mirrors our real company: I will give the CEO our real org chart and the CEO creates one digital twin per real employee; each twin's desk session is bound to that colleague's Feishu bot. A twin only receives its own colleague's messages by default, answers what it can on its own and relays the rest to the relevant colleague's twin, who passes it on to the real person. The CEO hires nobody on its own, schedules nothing and files no tickets; the company only relays and solves what it can.",
      },
    },
    createdOpeningCeo: "Organization created — opening the CEO's desk session",
    /** Create and settings dialogs: the model and the shared workspace, both optional. */
    modelField: "Model",
    modelInfo:
      "The model desk and ticket sessions run on by default; an employee given its own model in the org chart uses that instead. Takes effect from the next work round.",
    modelClear: "Back to the Project default",
    modelStale: "This model is no longer in the Project's model list",
    modelProjectDefault: "Project default",
    modelProjectDefaultNamed: (name: string): string => `Project default (${name})`,
    modelsLoadFailed:
      "The model list could not be read; you can still create with the Project default",
    machineCompanyModeOff:
      "Company mode is off on that machine. Turn it on in that machine's Settings first, then create the organization on it.",
    workspaceField: "Company workspace",
    workspaceInfo:
      "The directory the employees work in together: each employee's workspace is one of its sub-directories (or all of it), and desk and ticket sessions run inside it. It can be on one of the Project's connected machines: the organization then runs on that machine — its Agents and Sessions are there — and still belongs to this Project, which keeps a copy of its files. It cannot be moved afterwards.",
    workspaceEmpty: "The organization's own workspace/ directory",
    workspaceClear: "Use the organization's own directory",
    /** CEO budget field (create dialog): the CEO's ceiling is the company's, since everyone reports to it. */
    ceoBudget: "CEO budget",
    ceoBudgetHint: "A monthly cap; the CEO's budget is the whole company's",
    /** The create dialog's draft (org-draft.ts): restored on reopen, dropped on create or on demand. */
    draftRestored: "Restored the draft you had not submitted",
    clearDraft: "Clear draft",
    clearDraftConfirmLabel: "Clear",
    clearDraftConfirm:
      "Clear the draft? Everything filled in here and the saved draft are removed for good.",
    creating: "Creating…",
    /** Settings dialog (the switcher's entry). */
    settingsTitle: "Organization settings",
    timezone: "Timezone",
    timezoneHint: "An IANA timezone such as Asia/Shanghai",
    timezoneInfo: "Budget periods (calendar months) and channel day files follow this timezone",
    language: "Working language",
    languageInfo:
      "The language the organization works in: its handbook, the employee briefs, the CEO's initialization session and every desk's output are written in it; it is detected from the mission when the organization is created.",
    languages: {
      zh: "中文",
      en: "English",
    },
    approvalMode: "Approval mode",
    approvalModeInfo:
      "How tool calls in desk and ticket sessions are approved. Unattended runs never stop to ask a person, so there is no always-ask here.",
    approvalModes: {
      "allow-all": "Allow all",
      "read-only": "Read only",
      "deny-all": "Deny all",
    } as Record<string, string>,
    status: "Status",
    statusActive: "Running",
    statusPaused: "Paused",
    pause: "Pause organization",
    resume: "Resume organization",
    deleteOrg: "Delete organization",
    deleteOrgDesc:
      "Moves the organization to the Project's trash and, by default, permanently deletes the agents only it employs. Built-in agents and agents another organization also employs are kept.",
    deleteOrgConfirm:
      "The organization disappears from company mode. Its files go to the Project's trash (organizations/.trash) and can be moved back by hand. An agent deleted with it is gone for good, with all of its conversations. An agent that is kept stays in the Project with its desk and ticket conversations, but with the organization gone no page lists them any more; while the old CEO's agent exists, the id cannot be used for a new organization. To stop an organization without losing anything, pause it instead.",
    /** The confirmation's checkbox; the count is null until the organization's Agents are read. */
    deleteOrgAgents: (count: number | null) =>
      count === null
        ? "Also delete this company's agents"
        : `Also delete this company's agents (${count})`,
    deleteOrgWillDelete: (names: string) => `Will be deleted permanently: ${names}`,
    deleteOrgWillKeep: (names: string) => `Will be kept: ${names}`,
    deleteOrgKeptBuiltin: (name: string) => `${name} (built-in)`,
    deleteOrgKeptElsewhere: (name: string, orgNames: string) =>
      `${name} (also employed by ${orgNames})`,
    deleteOrgKeptUnknown: (name: string) => `${name} (employment unknown)`,
    /** Under the checkbox while another organization's chart cannot be read: nobody is deleted then. */
    deleteOrgChartUnreadable: (orgNames: string) =>
      `The chart of ${orgNames} cannot be read, so nobody is known to work only here; no agent is deleted until it is fixed.`,
    deleteOrgAgentsLoadFailed:
      "The organization's agents could not be read. Retry, or delete the organization alone and keep all of its agents.",
    /** Appended to the delete's toast: employees kept although the confirmation listed them as going, or never listed them. */
    deleteOrgKeptAfterAll: (names: string) =>
      `; kept ${names}, as they changed after the confirmation was shown`,
    deleteOrgKeptUnreadableAfterAll: (names: string, orgNames: string) =>
      `; kept ${names} because another organization's chart could not be read: ${orgNames}`,
    /** The delete's answer was lost, but the organization is gone: it was deleted. */
    deletedAnswerLost: (orgId: string) =>
      `Organization ${orgId} deleted, though its answer did not arrive; the lists were read again`,
    deleteOrgTypeId: (orgId: string) => `Type ${orgId} to confirm`,
    deleted: (orgId: string) => `Organization ${orgId} deleted`,
    deletedWithAgents: (orgId: string, count: number) =>
      `Organization ${orgId} deleted, with ${count === 1 ? "1 agent" : `${count} agents`}`,
    deleteOrgAgentsFailed: (orgId: string, names: string) =>
      `Organization ${orgId} deleted, but these agents could not be deleted: ${names}`,
    pauseInfo:
      "Paused stops every automatic trigger — calendar events no longer fire and @-mentions are not delivered to employees; you can still open any desk session and talk directly. Pausing deletes nothing: its conversations, employees and tickets stay reachable.",
    settingsLoadFailed: "The organization's settings could not be read",
    /** Employee state dot, and the CEO mark. */
    employeeStates: {
      running: "Running",
      idle: "On desk",
      paused: "Budget paused",
    } as Record<string, string>,
    ceo: "CEO",
    reportsTo: (name: string): string => `Reports to ${name}`,
    openDesk: "Open desk session",
    openingDesk: "Opening the desk session…",
    /** Principals as the chat and tickets name them. */
    principalSystem: "System",
    principalAll: "Everyone",
    /** A data path in a ticket drawn as a capsule: the hover names the whole path, a click copies it. */
    pathCapsule: {
      hint: (path: string): string => `${path}\nClick to copy the full path`,
      copy: (path: string): string => `Copy path ${path}`,
    },
    /** Spend against a budget, and the unbounded case. */
    spendOfBudget: (spend: string, budget: string): string => `${spend} / ${budget}`,
    noBudget: "Unbounded",
    budgetUnit: (symbol: string): string => `${symbol} / month`,
    budgetStoredAs: (amount: string): string => `Stored as ${amount} / month`,
    /** The 工位 group under the company sidebar's channel list: one row per employee. */
    sessionList: {
      desks: (n: number): string => `Desks (${n})`,
      deskOf: (name: string): string => `${name}'s desk`,
      running: "Running",
      noEmployees: "This organization has no employees yet",
      untitledSession: "Untitled session",
      loadFailed: "The employee list could not be loaded",
      temporary: (n: number): string => `Temporary (${n})`,
      temporaryEntry: (title: string): string => `Temporary · ${title}`,
      closeTemporary: "Remove from Temporary",
      closeAllTemporary: "Close all",
      agentMissing: "Agent deleted; its desk cannot be opened",
    },
    overview: {
      title: "Overview",
      info: "The organization on one page: employees, the board, today's calendar and this period's budget, plus what needs your decision. A corner button on each block opens its page.",
      employees: "Employees",
      onDesk: "On desk",
      running: "Running",
      paused: "Budget paused",
      board: "Board",
      blocked: "Blocked",
      today: "Today's calendar",
      todayEmpty: "Nothing scheduled today",
      spend: "This period's spend",
      reviewTickets: "Tickets in review",
      alerts: "Alerts",
      alertsEmpty: "No budget alerts this period",
      /** A fresh organization: point the user at the CEO. */
      firstStep:
        "The organization is brand new: open the CEO's desk session to confirm the mission, hire employees and set up the calendar.",
      /** The hero: who made it, how big it is, which period the spend counts. */
      createdBy: (user: string): string => `Created by ${user}`,
      employeesCount: (n: number): string => `${n} employee${n === 1 ? "" : "s"}`,
      period: (period: string): string => `Period ${period}`,
      openCeoDesk: "Open the CEO's desk",
      refreshFailed: "The refresh failed; this is the last data read",
      /** The hero's mission, clamped to one line until the toggle opens it. */
      mission: "Mission",
      expand: "Expand",
      collapse: "Collapse",
      /** The KPI strip. */
      openTickets: "Open tickets",
      boardTotal: (n: number): string => `${n} in total`,
      todayCount: (n: number): string => `${n} event${n === 1 ? "" : "s"}`,
      upcoming: "Upcoming",
      failed: "Not on time",
      budgetLeft: (amount: string): string => `${amount} left`,
      overBudget: (amount: string): string => `${amount} over`,
      /** The corner button of a KPI cell and of the hero's spend block: where it jumps to. */
      openChart: "Open the org chart",
      openBoard: "Open the ticket board",
      openCalendar: "Open the calendar",
      openFinance: "Open finance",
      /** The counts under the board bar: each opens the board filtered to the column it counts. */
      openColumn: (column: string): string => `Open the "${column}" tickets`,
      /** The three first steps of a new organization (replaces the empty sections). */
      firstStepsTitle: "First steps",
      firstStepsInfo:
        "The guide for a brand-new organization: talk to the CEO about the mission, hire, schedule. Once the first employee is hired or the first ticket filed, the dashboard takes its place.",
      stepCeoTitle: "Talk to the CEO",
      stepCeoBody:
        "Open the CEO's desk session, confirm the mission and let it propose the structure and the first tickets.",
      stepHireTitle: "Hire employees",
      stepHireBody:
        "On the org chart, hire subordinates for the CEO: an existing Agent or a new one, with a title and a budget.",
      stepScheduleTitle: "Schedule the work",
      stepScheduleBody:
        "On the calendar, give employees their rounds: when one is due, its prompt goes to the employee's desk session.",
      stepDone: "Done",
      goToChart: "Open the org chart",
      goToCalendar: "Open the calendar",
      /** The inbox: what names the reader, what is stuck and what has landed, newest first. */
      inbox: "Inbox",
      inboxInfo:
        "The three things the organization has to tell you, newest first: messages naming you (or everyone) in the all-hands channel, blocked tickets, and the tickets closed as done this period. For anything else, read the channel and the board themselves.",
      inboxEmpty: "Nothing in the inbox.",
      /** The filter chips over the rows, each with its own count. */
      inboxFilters: { all: "All", mention: "@me", blocked: "Blocked", done: "Done" },
      /** The chip that leads a row, naming what the row is. */
      inboxCategories: { mention: "@me", blocked: "Blocked", done: "Done" },
      /** Today's timeline. */
      timelineMore: (n: number): string => `${n} more — open the calendar`,
    },
    calendarOutcomes: {
      fired: "Fired",
      queued: "Queued",
      paused: "Paused",
      missed: "Missed",
      error: "Error",
    } as Record<string, string>,
    chart: {
      title: "Org Chart",
      info: "The employee tree is the reporting line: the CEO at the root, every node an employee Agent. The menu in a node's top-right corner opens its desk session and holds the personnel actions, each of which rewrites the chart file. The canvas zooms with the wheel and pans by dragging; click the percentage to fit the whole chart in the window again.",
      empty: "The chart is empty",
      nodeMenu: "Employee actions",
      hire: "Hire a subordinate",
      setBudget: "Set budget",
      changeReportsTo: "Change reporting line",
      nameAndAvatar: "Name and avatar",
      profileTitle: (name: string) => `Name and avatar — ${name}`,
      employeeName: "Name",
      employeeNameHint: (agentId: string) =>
        `What people call this employee here, in any language; it works after @ like the id (${agentId}). Two employees with the same name are shown with their ids noted. Empty: the Agent's own name.`,
      employeeNameHireHint:
        "What people call this employee here, in any language — it works after @ like the id. Empty: the Agent's own name.",
      renewDesk: "New desk session",
      leave: "Leave the organization",
      ceoCannotLeave: "The CEO cannot leave",
      setThinkingLevel: "Set thinking level",
      agentMissing: "Agent deleted",
      ceoMissing: (ceoId: string): string =>
        `The CEO's Agent was deleted, so the organization cannot run: create an Agent with the id ${ceoId} again to restore it.`,
      invalidEntry: "This entry is invalid",
      workspaceTail: "Workspace",
      /** Hire dialog. */
      hireTitle: (manager: string): string => `Hire a subordinate for ${manager}`,
      hireSource: "Source",
      hireExisting: "Pick an existing Agent",
      hireNew: "Create a new Agent",
      agent: "Agent",
      pickAgent: "Pick an Agent…",
      noAgentsLeft: "No Agent in this Project is left to hire",
      agentId: "Agent id",
      agentIdHint:
        "2–64 characters: a lowercase letter, then lowercase letters, digits or underscores",
      agentName: "Name",
      agentNameHint: "Leave empty to use the Agent id",
      agentDescription: "Description",
      plugins: "Plugins",
      pluginsHint:
        "agent-company (the organization procedures) and agent-development (development skills) are installed by default",
      pluginsPlaceholder: "No plugins picked",
      pluginsPicked: (n: number): string => `${n} plugin${n === 1 ? "" : "s"} picked`,
      pluginsEmpty: "The plugin library has nothing to install",
      employeeTitle: "Title",
      employeeTitlePlaceholder: "e.g. Docs engineer",
      duties: "Duties",
      dutiesHint: "Written into the chart; the employee reads it at every work run",
      workspace: "Workspace",
      workspaceHint:
        "A sub-directory of the shared workspace (`.` for all of it), or an absolute path that already exists",
      budget: "Monthly budget",
      budgetHint:
        "A monthly cap, leave empty for unbounded; counts the employee plus every subordinate",
      hireStdioQuestion: (name: string): string => `Hire ${name}?`,
      hired: (name: string): string => `Hired ${name}`,
      /** Budget / reporting line / desk renewal / leave dialogs. */
      budgetTitle: (name: string): string => `Set the budget of ${name}`,
      reportsToTitle: (name: string): string => `Change who ${name} reports to`,
      reportsToCycle: "Cannot report to itself or to one of its own subordinates",
      renewDeskTitle: (name: string): string => `A new desk session for ${name}`,
      renewDeskExplain:
        "A new desk session opens with a fresh context; a changed workspace is written to the org chart.",
      workspaceInvalid:
        "Invalid workspace: it must be a sub-directory of the shared workspace, or an absolute path that already exists.",
      renewed: "Moved to a new desk session",
      leaveConfirm: (name: string): string =>
        `Have ${name} leave? It is removed from the chart and its subordinates report to its manager instead; the Agent and every session are kept.`,
      left: (name: string): string => `${name} has left`,
      saved: "Chart updated",
      /** The page: the canvas and its zoom control, the legend, counts, a failed refresh, the detached row. */
      canvas: "Org chart canvas",
      zoom: "Zoom",
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      zoomFit: "Fit to window",
      legend: "State legend",
      employeeCount: (n: number): string => `${n} employee${n === 1 ? "" : "s"}`,
      spend: "This period's spend",
      refreshFailed: (error: string): string => `Refresh failed: ${error}`,
      detached: "Manager not in the chart",
      detachedNotice: (n: number): string =>
        `${n} employee${n === 1 ? "" : "s"} cannot reach the CEO along the reporting line: the manager left the organization, or the line loops. Use "Change reporting line" to reattach them.`,
      /** Hire and edit dialogs: the two sections, the current value, and the field hints. */
      hireAgentSection: "Agent",
      hirePositionSection: "Position",
      agentHint: "Only Agents of this Project not yet in the organization",
      clearBudget: "Set unbounded",
      currentValue: (value: string): string => `Current: ${value}`,
      manager: "Manager",
      reportsToHint:
        "Only employees outside its own subtree are listed; its subordinates move along with it",
      thinkingLevelTitle: (name: string): string => `Set ${name}'s thinking level`,
      thinkingLevelInfo:
        "Written to the employee's Agent config, the same setting as this Agent's in development mode. The desk session uses it from its next model context and new ticket sessions open on it; a level picked inside the desk session pins only that session.",
      thinkingLevelDefault: (level: string): string => `Project default (${level})`,
      thinkingLevelPinned: (level: string): string =>
        `The current desk session is pinned to "${level}" on its own; this setting reaches the desk from its next desk session.`,
    },
    calendar: {
      title: "Calendar",
      info: "Every employee's calendar events in a month / week / day view. Each event belongs to one employee and sends its prompt to that employee's desk session when due; colours tell employees apart, and past instances show what the trigger did. Calendar events drive employees' desk sessions to check the board and push tickets on time; use New event, top right, to schedule one for an employee.",
      month: "Month",
      week: "Week",
      day: "Day",
      today: "Today",
      prev: "Previous",
      next: "Next",
      allEmployees: "All employees",
      filterEmployee: "Filter by employee",
      create: "New event",
      createTitle: "New calendar event",
      editTitle: (name: string): string => `Edit event "${name}"`,
      employee: "Employee",
      name: "Name",
      nameHint: "The file name (without .toml); fixed once created",
      prompt: "Prompt",
      enabled: "Enabled",
      startAt: "Start",
      endAt: "End",
      period: "Period",
      periodHint: "30m / 12h / 7d, empty for a one-off; 5m at the shortest",
      delete: "Delete event",
      deleteConfirm: (name: string): string => `Delete event "${name}"?`,
      outcome: "Outcome",
      lastFired: "Last fired",
      nextFire: "Next fire",
      past: "Past",
      pausedNote: "Paused: due slots are skipped, not fired",
      disabledNote: "Disabled",
      invalidFiles: "Calendar files that failed to parse",
      empty: "No events yet",
      emptyHint:
        "Calendar events drive employees' desk sessions to check the board and push tickets on time; use New event, top right, to schedule one for an employee.",
      moreEvents: (n: number): string => `${n} more`,
      /** The month cell's "+N more" is a button: its accessible name, and the day panel it opens. */
      moreEventsExpand: (n: number): string => `${n} more, expand`,
      openDay: "Open the day",
      weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as readonly string[],
      allDay: "All day",
      promptHint:
        "What the employee should sweep at this moment, e.g. check the board, push its tickets, report in a channel",
      monthTitle: (year: number, month: number): string =>
        `${
          [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December",
          ][month - 1] ?? month
        } ${year}`,
      /** How an event recurs, for the legend: the period read as a cadence with the time of day. */
      cadence: {
        once: "One-off",
        minutes: (n: number): string => `Every ${n} min`,
        hours: (n: number): string => `Every ${n} h`,
        daily: (time: string): string => `Daily ${time}`,
        days: (n: number, time: string): string => `Every ${n} days ${time}`,
        weekly: (time: string): string => `Weekly ${time}`,
        weeks: (n: number, time: string): string => `Every ${n} weeks ${time}`,
        invalid: "Invalid period",
      },
      legendEmpty: "No events yet",
      legendFilter: (name: string): string => `Show only ${name}'s events`,
      createAt: (label: string): string => `New event at ${label}`,
      loadFailed: (error: string): string => `Could not load the calendar: ${error}`,
      /** The "×" that puts the empty-calendar note away for good (the same sentence stays in the page's "?"). */
      dismissHint: "Got it",
      /** Behind the start time's "?": why two employees should not share one minute. */
      staggerHint:
        "Stagger the rota: give every employee its own minute; desks that fire together compete for the same budget and tickets.",
      /** Heads the advisory lines a calendar write answers with (the lines themselves come from the server, in English). */
      warningsPrefix: "Rota notice",
    },
    tickets: {
      title: "Tickets",
      info: "Five columns are a ticket's life: proposed → in progress → review → done / rejected. Click a card to open its detail in place, and drag it to another column to move it (on a touch screen, press and hold the card first); a blocked ticket stays in its column with a badge. A ticket is the organization's unit of work: use New ticket, top right, to create one and name an owner, and the owner's desk session starts a ticket session for it.",
      columns: {
        proposed: "Proposed",
        in_progress: "In progress",
        review: "Review",
        done: "Done",
        rejected: "Rejected",
      } as Record<string, string>,
      blockedOnly: "Blocked only",
      create: "New ticket",
      createTitle: "New ticket",
      empty: "No tickets yet",
      emptyHint:
        "A ticket is the organization's unit of work: use New ticket, top right, to create one and name an owner, and the owner's desk session starts a ticket session for it.",
      /** The "×" that puts the empty-board note away for good (the same sentence stays in the page's "?"). */
      dismissHint: "Got it",
      columnEmpty: "Empty",
      ticketTitle: "Title",
      goal: "Goal",
      goalHint: "What to achieve, in a paragraph",
      acceptance: "Acceptance criteria",
      acceptanceHint: "What counts as done; checked one by one at review",
      result: "Result",
      owner: "Owner",
      noOwner: "Unassigned",
      ownerSelf: "Yourself",
      parent: "Parent ticket",
      noParent: "None",
      notify: "Notify",
      notifyHint: "Comma-separated principals, e.g. agent:ceo, user:alice",
      notifyInfo: "These principals are notified when the ticket's status changes",
      priority: "Priority",
      due: "Due",
      noDue: "None",
      blocked: "Blocked",
      blockedReason: "Blocked reason",
      blockedBy: "Waiting on",
      blockedTooltip: (reason: string, by: string): string =>
        `Blocked: ${reason} (waiting on ${by})`,
      unblock: "Unblock",
      unblockConfirm: (title: string): string => `Unblock "${title}"?`,
      block: "Mark blocked",
      blockTitle: "Mark blocked",
      blockReasonHint: "One line on what it is stuck on",
      blockByHint: "The ticket or principal it waits on",
      sessions: "Ticket sessions",
      sessionsCount: (n: number): string => `${n} session${n === 1 ? "" : "s"}`,
      progress: "Progress",
      progressEmpty: "No progress recorded yet",
      addProgress: "Add progress",
      progressPlaceholder: "One line on what moved…",
      children: "Child tickets",
      childrenEmpty: "No child tickets",
      cost: "This ticket's cost",
      rolledUpCost: "Total cost",
      parentLine: (title: string): string => `Parent ticket: ${title}`,
      moveTitle: "Move ticket",
      moveConfirm: (title: string, column: string): string => `Move "${title}" to "${column}"?`,
      rejectReason: "Rejection reason",
      rejectReasonHint: "One line on why, recorded under the ticket's result",
      moved: "Ticket moved",
      invalid:
        "This ticket is invalid: its status disagrees with its column, or its id is duplicated",
      invalidFiles: "Ticket files that failed to parse",
      edit: "Edit fields",
      saved: "Ticket saved",
      created: "Ticket created",
      detail: "Ticket detail",
      back: "Back",
      dragHint: "Drag to another column to move it",
      searchPlaceholder: "Search title or id",
      searchNoMatch: "No matching tickets",
      dropHere: "Drop here",
      overdue: "Overdue",
      summary: "Details",
      history: "History",
      historyEmpty: "No history yet",
      historyActions: {
        created: "created",
        assigned: "assigned to",
        moved: "moved to",
        blocked: "blocked",
        unblocked: "unblocked",
        progress: "noted progress",
        session_started: "started a session",
        session_attached: "attached a session",
        edited: "edited",
      } as Record<string, string>,
      slug: "Id slug",
      slugHint:
        "Lowercase English words joined by hyphens, e.g. marketplace-site; no digits, derived from the title when left empty",
      slugInvalid: "Lowercase English words joined by hyphens only, no digits",
      noGoal: "No goal yet",
      noAcceptance: "No acceptance criteria yet",
      noResult: "No result yet",
      moveTo: "Move to…",
      move: "Move",
      copyId: "Copy ticket id",
      invalidTickets: "Invalid tickets",
      loadFailed: (error: string): string => `Could not load the board: ${error}`,
    },
    finance: {
      title: "Finance",
      info: "Budgets are set per employee and count the employee plus every subordinate; a period is a calendar month in the organization's timezone. Reaching 80% warns, reaching 100% pauses that employee's automatic triggers.",
      period: "Period",
      thisPeriod: "This period",
      prevPeriod: "Previous period",
      total: "Total",
      unpriced: "* Some usage ran on a model without pricing; the cost is a lower bound",
      budget: "Budget",
      editBudget: "Edit budget",
      budgetPlaceholder: "Unbounded",
      clearBudget: "Clear",
      budgetSaved: "Budget updated",
      own: "Own spend",
      cumulative: "Cumulative",
      /** The spend tree reads cumulative against budget in one column; own spend rides in the row tooltip. */
      cumulativeBudget: "Cumulative spend / budget",
      ratio: "Ratio",
      warned: "Warned",
      paused: "Paused",
      spendTree: "Spend tree",
      spendTreeInfo:
        "Expanded along the reporting line: cumulative spend includes every subordinate, and budget and ratio use the same measure.",
      ticketsTable: "Ticket spend",
      ticketsInfo:
        "Each ticket's contributing-session cost; the total cost adds up along parent tickets. A session attached to several tickets is shared between them.",
      ticketsEmpty: "No ticket spend this period",
      rolledUp: "Total cost",
      /** The ledger's fold: child tickets are hidden until the parent's chevron opens them. */
      expandChildren: "Show child tickets",
      collapseChildren: "Hide child tickets",
      childCount: (n: number): string => `${n} child ticket${n === 1 ? "" : "s"}`,
      trend: "Trend",
      alerts: "Alerts and pauses",
      alertsEmpty: "No alerts this period",
      alertWarned: (name: string, at: string): string =>
        `${name} reached 80% of its budget at ${at}`,
      alertPaused: (name: string, at: string): string =>
        `${name} reached its budget at ${at}; automatic triggers paused`,
      alertsHint:
        "To lift a pause, raise the employee's budget or clear it; the next check resumes it automatically.",
      /** The KPI row under the title. */
      kpiTotal: "Total spend",
      orgBudget: "Organization budget (CEO)",
      kpiEmployees: "Employees",
      budgetsSet: (n: number): string => `${n} with a budget`,
      thresholds: "80% warns, 100% pauses",
      kpiAlerts: "Alerts",
      alertsSummary: (warned: number, paused: number): string =>
        `${warned} warned · ${paused} paused`,
      /** Column header explanations, and the tree's root mark. */
      cumulativeInfo:
        "The employee's own spend plus every subordinate's; budget and ratio use this measure.",
      rolledUpInfo: "This ticket plus its children.",
      root: "Root",
      /** The inline budget editor. */
      budgetEmptyHint: "Leave empty for unbounded",
      saveBudget: "Save budget",
      cancelEdit: "Cancel",
      editBudgetOf: (name: string): string => `Edit the budget of ${name}`,
      /** The trend section. */
      trendInfo:
        "The daily cost of every session in the organization, by the organization's timezone; only days with spend are drawn.",
      trendEmpty: "No spend recorded this period yet",
      /** The alert list. */
      alertsInfo:
        "Every check compares cumulative spend with the budget: reaching 80% records a warning, reaching 100% pauses the employee's and its subordinates' automatic triggers; lifting the pause resumes them.",
      pausedGroup: "Automatic triggers paused",
      warnedGroup: "Warned",
      warnedAt: (at: string): string => `reached 80% at ${at}`,
      pausedAt: (at: string): string => `reached 100% at ${at}`,
      /** A refetch failed while the last good data is still on screen. */
      refreshFailed: "Refresh failed; showing the last loaded data",
    },
    activity: {
      title: "Activity",
      open: "Activity",
      openTitle: "Every run of an Action in this organization",
      info: "Every write to the proposals and roadmaps is an Action, and each run of one is listed here — who ran it, on what, from where, and how it ended, refused attempts included. Newest first.",
      subject: "Subject",
      by: "Who",
      key: "Action",
      apply: "Filter",
      clear: "Clear",
      loadMore: "Load more",
      empty: "No runs yet.",
      loadFailed: "Could not read the activity",
      outcome: {
        running: "running",
        succeeded: "succeeded",
        refused: "refused",
        failed: "failed",
        aborted: "aborted",
        abandoned: "abandoned",
      },
      via: {
        web: "on the web",
        cli: "from the CLI",
        session: "from a session",
        api: "over the API",
        notify: "as a notice",
      },
      hookErrors: (errors: string) => `After hooks or notices failed: ${errors}`,
    },
    roadmaps: {
      listTitle: "Roadmaps",
      /** The fold under the five most recent, read as "More (n)" like the channel list's "Archived (n)". */
      moreGroup: "More",
      all: "All roadmaps",
      open: "Open a roadmap",
      none: "No roadmap yet.",
      loadFailed: "Could not load the roadmaps",
      /** A row's context menu (right-click, press-and-hold, Shift+F10): copies the roadmap's number as `#n`. */
      copyId: "Copy roadmap ID",
      panelTitle: (n: number) => `Roadmap #${n}`,
      hidePanel: "Back to the room",
      detailLoadFailed: "Could not read the roadmap",
      status: {
        awaiting_room: "waiting for its room",
        discussing: "discussing",
        established: "established",
      } as Record<string, string>,
      moderator: "moderator",
      proposals: "Proposals",
      roadmapItems: "Derived roadmaps",
      showFinished: (n: number): string => `Show ${n} merged or rejected`,
      hideFinished: (n: number): string => `Hide ${n} merged or rejected`,
      finishedToggleTitle:
        "Merged and rejected proposals are finished; they keep their place in the list when shown",
      noItems: "No items yet.",
      stage: { draft: "draft", brief: "brief", delegated: "delegated" },
      childRoadmap: (n: number) => `Roadmap #${n}`,
      statusUnknown: "status unknown",
      statusUnknownHint:
        "The proposals list does not have this proposal yet; its status shows here once it does.",
      openProposal: "Open the proposal",
      approvals: "approvals",
      waiting: "waiting",
      approve: "Approve",
      approveFailed: "Could not approve",
      approveHint:
        "A proposal item is only a brief until it has its approvals (the moderator's and another member's by default); the last one creates its proposal.",
    },
    channels: {
      listTitle: "Channels",
      drawerLabel: "Channel list",
      allHands: "All hands",
      mine: "My channels",
      others: "Other channels",
      archivedGroup: "Archived",
      newChannel: "New channel",
      noChannels: "No channels yet",
      loadFailed: "Could not load the channels",
      join: "Join",
      joining: "Joining…",
      joined: "Joined the channel",
      joinTitle: "Join channel",
      joinConfirm:
        "Once you join, messages in this channel that @ you reach you, and you can post here.",
      mentionChip: "@me",
      badgeUnread: (n: number): string => `${n} unread`,
      badgeMentions: (n: number): string => `${n} mentioning me`,
      streamLabel: (name: string): string => `Messages in ${name}`,
      purpose: "Purpose",
      purposeEmpty: "No purpose written yet",
      memberCount: (n: number): string => `${n} member${n === 1 ? "" : "s"}`,
      memberList: "Channel members",
      invite: "Invite",
      inviteTitle: "Invite to the channel",
      inviteSearch: "Search employees and members",
      inviteEmpty: "Nobody left to invite",
      invited: (name: string): string => `Invited ${name}`,
      leave: "Leave",
      leaveTitle: "Leave the channel",
      leaveConfirm: (name: string): string =>
        `Leave "${name}"? You can still read it, but no @ will reach you and you cannot post until you join again.`,
      left: "Left the channel",
      channelMenu: "Channel actions",
      rename: "Rename",
      renameTitle: "Rename the channel",
      editPurpose: "Edit purpose",
      purposeTitle: "Edit the channel's purpose",
      alwaysNotify: "Always notify",
      alwaysNotifyHint:
        "a message with no @ counts as mentioning this member too: an employee's desk is triggered, a person sees it under @me",
      notifyLine: (names: string): string => `A message with no @ reaches: ${names}`,
      archive: "Archive",
      unarchive: "Unarchive",
      archiveTitle: "Archive the channel",
      archiveConfirm: (name: string): string =>
        `Archive "${name}"? It becomes read-only and folds away under Archived; you can unarchive it at any time.`,
      archived: "Channel archived",
      unarchived: "Channel unarchived",
      archivedNotice: "This channel is archived and read-only. Unarchive it to post again.",
      notMemberNotice: "You are not in this channel yet. Join it to post.",
      channelLoadFailed: "Could not load the channel",
      allHandsInfo:
        "The all-hands channel is created with the organization: everyone in the organization is here — every employee, every Project member, and you, reading along — nobody can leave it and it cannot be archived. System notices — budget alerts and the like — are posted here.",
      channelInfo:
        "An invitation-only channel: an employee joins only when a member invites it, and an @ delivers within the channel's membership. People may join any channel themselves, and can read every channel.",
      allHandsNoArchive: "The all-hands channel cannot be archived",
      createTitle: "New channel",
      creating: "Creating…",
      created: "Channel created",
      idField: "Channel id",
      idHint: "2–64 characters: a lowercase letter, then lowercase letters, digits or underscores",
      idReserved: "default_channel belongs to the all-hands channel",
      idTaken: "That id is already taken",
      nameField: "Display name",
      nameHint: "Defaults to the id",
      purposeHint: "One line on what this channel is for",
      empty: "No messages yet",
      emptyHint:
        "Only an @ reaches an employee: @employee delivers to its desk session, @all to every member of the channel; a message without one is just a note.",
      placeholder: "Type a message — Enter sends, Shift+Enter breaks the line, @ mentions a member",
      send: "Send",
      you: "You",
      mentionAll: "Everyone",
      mentionAllDesc: "Every member of the channel",
      employees: "Employees",
      members: "Members",
      earlierDays: "Earlier days",
      ticketRef: (id: string): string => `Ticket ${id}`,
      sessionRef: "View session",
      replyTo: "Reply to",
      /** The ref chips' tooltips: what the chip's own text does not say — where it lands. */
      openTicketRef: "Open the ticket",
      replyToJump: "Jump to the message this replies to",
      hop: (n: number): string => `Relay · hop ${n}`,
      hopInfo:
        "Sent automatically by an employee's work run, N relays down an @-chain: a message from a person or the calendar is hop 0, an employee's reply from the run it triggered is hop 1 (unmarked), the reply of the next employee it @-mentioned is hop 2 … At the organization's chain limit (3 by default) an @ is recorded but triggers nobody, so two employees cannot @ each other all night.",
      hopSummary:
        'A mentioned employee may @ somebody else in its reply, which is an @-chain: from hop 2 a message is marked "Relay · hop N", and at the organization\'s chain limit (3 by default) an @ is recorded but triggers nobody.',
      today: "Today",
      yesterday: "Yesterday",
      noEarlier: "No earlier messages",
      unreadDivider: "Unread",
      newMessages: (n: number): string => `${n} new message${n === 1 ? "" : "s"}`,
      mentionPanel: "Mention",
      mentionsYou: "Mentions you",
      systemMessage: "System message",
      sentAt: (time: string): string => `Sent at ${time}`,
      notices: {
        employee_joined: (agent: string, title: string, manager: string): string =>
          `${agent} joined as ${title}, reporting to ${manager}.`,
        employee_left: (agent: string, manager: string): string =>
          `${agent} left the organization; reports now go to ${manager}.`,
        channel_created: (by: string): string => `${by} created the channel.`,
        channel_archived: (by: string): string => `${by} archived the channel.`,
        channel_unarchived: (by: string): string => `${by} unarchived the channel.`,
        channel_joined: (principal: string): string => `${principal} joined the channel.`,
        channel_invited: (by: string, principal: string): string =>
          `${by} invited ${principal} to the channel.`,
        channel_left: (principal: string): string => `${principal} left the channel.`,
        channel_removed: (by: string, principal: string): string =>
          `${by} removed ${principal} from the channel.`,
        budget_warned: (
          agent: string,
          percent: string,
          period: string,
          cost: string,
          budget: string,
        ): string =>
          `Budget warning: ${agent} has used ${percent}% of its ${period} budget (${cost} / ${budget} USD).`,
        budget_paused: (
          agent: string,
          percent: string,
          period: string,
          cost: string,
          budget: string,
        ): string =>
          `Budget pause: ${agent} reached ${percent}% of its ${period} budget (${cost} / ${budget} USD). Its calendar and its subordinates' are paused until the next month or a raised budget; mentions and direct conversations still work.`,
        ticket_blocked: (ticket: string, title: string): string =>
          `Ticket ${ticket} (${title}) is blocked.`,
        ticket_done: (ticket: string, title: string): string =>
          `Ticket ${ticket} (${title}) is done.`,
        ticket_rejected: (ticket: string, title: string): string =>
          `Ticket ${ticket} (${title}) was rejected.`,
      },
    },
    /** The handbook page: the knowledge base directory, its index and its documents. */
    handbook: {
      /** The page could not read the handbook's listing (which names its directory). */
      loadFailed: "Could not load the handbook",
    },
    /** The proposals page (the company-proposals plugin): the queue, one proposal's detail, its comments and the actions on it. */
    proposals: {
      title: "Proposals",
      info: "A proposal describes one change — the interfaces it touches, how, why, and one test case — written by an employee and built at the same time, its PR among the materials. Select a passage of the body to comment on it, then send the comments to the author in one batch with Request changes; approving requests the merge. Link one as proposal:<number>.",
      newProposal: "New proposal",
      newTitle: "New proposal",
      author: "Author",
      authorHint: "The employee that writes it; your brief goes straight to its desk",
      brief: "Brief",
      briefHint: "What to change and why, in a sentence or two",
      titleField: "Title",
      titleHint: "The author names it when writing",
      created: (n: number): string => `Proposal #${n} created`,
      queue: "Queue",
      search: "Search proposals",
      searchPlaceholder: "Search: is:open author:… roadmap:… text",
      /** The filter chips under the search box: lifecycle states, all, and the unread toggle. */
      chip: {
        group: "Filter by state",
        open: "Open",
        ready: "Ready",
        approved: "Approved",
        merged: "Merged",
        rejected: "Rejected",
        all: "All",
        unread: "Unread",
      },
      noMatch: (q: string): string => `No proposal matches "${q}"`,
      showAll: "Show all",
      queueEmpty: "No proposals yet",
      queueEmptyHint:
        "Click New proposal at the top right to delegate a change to an employee: it writes the proposal while another employee builds it.",
      dismissHint: "Got it",
      notFound: "Proposal does not exist",
      pickOne: "Pick a proposal from the queue",
      backToQueue: "Back to proposals",
      updated: "Updated",
      loadFailed: "Failed to load the proposal",
      unreadBadge: (n: number): string => `${n} unread`,
      unreadNote: (n: number): string => `${n} unread events`,
      status: {
        drafting: "Drafting",
        ready: "Ready",
        approved: "Approved",
        merged: "Merged",
        rejected: "Rejected",
      } as Record<string, string>,
      revision: (n: number): string => `Revision ${n}`,
      /** The panel above the body while an older approval stands: what changed since it. */
      diff: {
        title: (approved: number, head: number): string =>
          `Revised since approved r${approved} → r${head}`,
        approvedBy: (who: string, when: string): string => `Approved by ${who} ${when}`,
        hint: "An approval covers one revision; the author has published since, so it needs approving again.",
        view: { label: "View", changes: "Changes", latest: "Latest" },
        sectionAdded: "added",
        sectionRemoved: "removed",
        addedLabel: "Added",
        removedLabel: "Removed",
        changedLabel: "Changed",
        loadFailed: "Could not read the approved revision",
      },
      /** Under a proposal's title: the roadmaps whose items lead to it. */
      roadmaps: {
        label: "Roadmaps",
        roadmap: (n: number, name: string): string => `Roadmap #${n} «${name}»`,
        item: "item",
        open: "Open the roadmap",
        filter: "its proposals",
      },
      noRevision: "Not published yet",
      implementer: "Implementer",
      noImplementer: "Not yet named",
      delegatedBy: "Delegated by",
      briefSection: "Brief",
      materials: "Materials",
      materialsEmpty: "No materials yet — the implementer's PR lands here.",
      /** The impl section: the branch pair the proposal is implemented on, its PR and its patch. */
      impl: {
        title: "Implementation",
        info: "The head branch the proposal is implemented on and the base it is measured against. The patch is everything on the head since the two branches last met (their merge base); a PR opened for the head attaches here later.",
        empty: "No implementation registered yet.",
        branchOfPr: "The branches of this PR",
        openBranch: "Open this branch on GitHub",
        noBranchLink: (reason: string) => `No GitHub link for this branch: ${reason}`,
        pr: "PR",
        noPr: "No PR opened yet",
        statComputing: "Counting the changes…",
        statUnavailable: (reason: string): string => `The changes could not be counted: ${reason}`,
        statOpen: "Open the diff",
        statFiles: (n: number): string => `${n} file${n === 1 ? "" : "s"}`,
        compare: "Compare on GitHub",
      },
      /** The impl branch's diff view: a changed-files tree and each file's hunks. */
      implDiff: {
        open: "View diff",
        title: "Changes",
        files: "Changed files",
        loading: "Reading the diff…",
        loadFailed: "Could not read the diff",
        retry: "Retry",
        empty: "The head has nothing past its base.",
        emptyWhitespace: "Nothing changes once whitespace is ignored.",
        totals: (files: number, additions: number, deletions: number): string =>
          `${files} file${files === 1 ? "" : "s"}, +${additions} −${deletions}`,
        layout: "Layout",
        unified: "Unified",
        split: "Split",
        ignoreWhitespace: "Ignore whitespace",
        rootDir: "(root)",
        status: {
          added: "Added",
          deleted: "Deleted",
          modified: "Modified",
          renamed: "Renamed",
        } as Record<"added" | "deleted" | "modified" | "renamed", string>,
        renamedFrom: (from: string): string => `renamed from ${from}`,
        binary: "Binary file; its content is not shown.",
        tooLarge: (kib: number): string => `Over ${kib} KiB: counts only.`,
        diffLimit: (mib: number): string =>
          `The whole diff reached its ${mib} MiB cap before this file: counts only.`,
        noPatch: "GitHub sent no patch for this file: it is binary, or too large.",
        noContent: "No content changes.",
        fromGithub: (reason: string): string =>
          `The mirror could not answer (${reason}), so this is GitHub's comparison: at most 300 files, no patch for a binary or large file, and whitespace cannot be ignored.`,
        truncated: (n: number): string =>
          `GitHub lists at most ${n} files of a comparison; the rest are not shown.`,
      },
      /** Comments on a scope or test entry, a changed file, or changed lines. */
      targets: {
        commentScope: "Comment on this scope entry",
        commentTest: "Comment on this test",
        commentFile: "Comment on this file",
        commentLines: "Comment on these lines",
        commentingOn: "Commenting on",
        clearSelection: "Clear selection",
        hint: "Click a line number, then Shift-click another, or drag across lines, to comment on them.",
        oneSide: "Select lines on one side: removed lines and added lines are different files.",
        count: (n: number): string => `${n} comment${n === 1 ? "" : "s"}`,
        lines: (side: "old" | "new", start: number, end: number): string =>
          `${start === end ? `Line ${start}` : `Lines ${start}–${end}`} (${side === "old" ? "before" : "after"})`,
        onScope: (kind: string, file: string): string => `Scope · ${kind} ${file}`,
        onTest: (file: string): string => `Tests · ${file}`,
        onFile: (path: string): string => `Changed file · ${path}`,
        onRevision: (n: number): string => `On revision ${n}`,
        outdated: "Outdated",
        outdatedHint: "Written on an earlier head or base; the branches have moved since.",
        showLines: "Show the lines",
        hideLines: "Hide the lines",
      },
      materialKind: {
        pr: "PR",
        issue: "Issue",
        branch: "Branch",
        doc: "Document",
        ticket: "Ticket",
        url: "Link",
      } as Record<string, string>,
      /** A `pr` material's state on GitHub. */
      materialStatus: {
        draft: "Draft",
        open: "Open",
        merged: "Merged",
        closed: "Closed",
      } as Record<string, string>,
      scope: "Scope",
      scopeEmpty: "The author has not listed the files yet.",
      scopeFile: "File",
      openFile: "Open beside the proposal",
      filePanel: {
        label: "File",
        close: "Close the file",
        copyPath: "Copy path",
        resize: "Resize the file panel",
        loadFailed: "Could not read this file",
        binary: "A binary file; not shown here",
        truncated: "Only the first 512 KB is shown",
        matches: (n: number) => `${n} matching ${n === 1 ? "line" : "lines"}`,
        noMatch: "No line matches the name pattern",
      },
      scopePattern: "Name pattern",
      scopeRoot: "Root",
      scopeWorkspace: "the shared workspace",
      scopeKind: { edit: "edit", new: "new", delete: "delete", rename: "rename" },
      scopeState: {
        exists: "exists",
        new: "not created yet",
        missing: "missing",
        deleted: "deleted",
        renamed: "rename pending",
      },
      scopeMissingHint: (where: string): string => `Not found under ${where}`,
      tests: "Tests",
      testsEmpty: "The author has not listed the tests yet.",
      testKind: { existing: "existing", new: "new", delete: "delete" },
      testMissing: "file missing",
      testMissingHint: (where: string): string =>
        `Listed as existing, but the file is not under ${where}`,
      testsShowMore: (n: number): string => `Show ${n} more`,
      testsShowLess: "Show less",
      testGroupToggle: (group: string): string => `Collapse or expand the ${group} group`,
      testGroupsUndeclared: "Undeclared groups",
      testGroupsUndeclaredNote:
        "These groups are no longer declared under Settings → Plugins → Company proposals; the next publish must move their tests into a declared group.",
      sections: "Body",
      sectionsEmpty: "The author has not published a body yet.",
      events: "Events",
      sessions: "Implementation sessions",
      openSession: "Open the session",
      discussions: "Discussions",
      discuss: "Discuss",
      discussHint: (who: string): string =>
        `Open a session with ${who} to talk this proposal over; its conclusion reaches ${who}'s desk once`,
      discussOpened: "Discussion opened",
      discussionOpen: "Open",
      discussionConcluded: "Conclusion sent",
      comment: "Comment",
      comments: (n: number): string => `${n} comments`,
      commentPlaceholder: "Say something about this passage…",
      commentSelection: "Comment on selection",
      commentParagraph: "Comment on this paragraph",
      selectionHint: "Select a passage of the body to comment on it",
      selectedText: "Selected text",
      selectionNotPlaced: "The selection could not be placed in the text; select again.",
      sectionComments: (n: number): string => `${n} comment${n === 1 ? "" : "s"} on this section`,
      staleComments: "Comments on earlier revisions",
      commentedOn: (quote: string): string => `“${quote}”`,
      addComment: "Add comment",
      commentEdited: "Comment updated",
      commentDeleted: "Comment withdrawn",
      commentAdded: "Comment noted — Request changes sends it to the author",
      pending: "Pending",
      resolved: "Resolved",
      resolvedNote: (text: string): string => `Resolved: ${text}`,
      fromRevision: (n: number): string => `A passage of revision ${n}`,
      showResolved: (n: number): string => `${n} resolved`,
      requestChanges: (n: number): string => (n > 0 ? `Request changes (${n})` : "Request changes"),
      requestChangesTitle: "Request changes",
      requestChangesConfirm: (n: number): string =>
        `Send ${n} pending comments to the author as one batch? The author works through them and publishes a new revision.`,
      changesRequested: "Sent to the author",
      approve: "Approve and request merge",
      approveTitle: "Approve the proposal",
      approveConfirm: (title: string): string =>
        `Approve "${title}" and request the merge? The implementer merges it into the main branch.`,
      approved: "Approved; the implementer is asked to merge",
      reject: "Reject",
      rejectTitle: "Reject the proposal",
      rejectConfirm: (title: string): string => `Reject "${title}"?`,
      rejectReason: "Reason",
      rejectReasonHint: "One line, recorded as an event the author sees",
      rejected: "Rejected",
      markMerged: "Mark merged",
      markMergedTitle: "Mark merged",
      markMergedConfirm: (title: string): string => `Mark "${title}" as merged?`,
      merged: "Marked as merged",
      /** One line per event on the timeline, by kind. */
      event: {
        notify_failed: "a notification did not go out",
        created: "created the proposal",
        revised: (n: number): string => `published revision ${n}`,
        ready: "marked it ready",
        changes_requested: (n: number): string => `requested changes (${n} comments)`,
        implementation_started: (who: string): string => `asked ${who} to implement it`,
        material_added: (label: string): string => `added material ${label}`,
        feedback: "sent implementation feedback",
        runtime_feedback: "sent runtime feedback",
        resolved: "resolved a comment",
        approved: "approved it and requested the merge",
        merged: "reported it merged",
        rejected: "rejected the proposal",
        brief_edited: "rewrote the brief",
        author: (from: string, to: string): string => `handed it from ${from} to ${to}`,
        discussion_started: (who: string): string => `opened a discussion with ${who}`,
        discussion_concluded: "sent the discussion's conclusion to the owner's desk",
      },
      /** The capsule a `proposal:<n>` reference renders as: number, title, and the unread count when there is one. */
      capsule: (n: number, title: string): string => `#${n} ${title}`,
      capsuleUnread: (n: number): string => `${n} unread`,
      openProposal: "Open the proposal",
      /** The PR graph: the delivery repository's open PRs drawn as a commit graph, reached from the queue and from a proposal. */
      graph: {
        title: "PR graph",
        open: "Graph",
        openTitle: "Open the PR graph",
        openForProposal: "See this proposal in the PR graph",
        info: "Each open PR on the delivery repository is a node at its head, stacked layer by layer on the base branch by commit ancestry, newest on top. A node shows which proposal it is the impl PR of, how many commits it adds to the layer below, and the PRs the other origins have on the same branch. The chain is read by the handbook's stack rules: it passes through merged and closed layers, keeps a layer that forked inside the one below as stale (and the bottom layer, once the base branch moves on), and at a fork takes the branch that keeps going. Several stacks may start on the base branch side by side; each is drawn as its own line and its last layer is marked top. Where a fork would need the roadmap's order to decide, the graph marks it and names no top.",
        refresh: "Refresh",
        loadFailed: "Could not read the PR graph",
        partial: "The graph is partial; these could not be read:",
        base: "base",
        baseBehind: (n: number): string => `behind ${n}`,
        showOthers: "Show other PRs",
        showOthersHint:
          "Draw every open PR on the delivery repository, not only the organization's proposals and the PRs they are stacked on",
        connector:
          "Not a proposal of this organization: drawn because a proposal's PR is stacked on it",
        search: {
          label: "Search the PR graph",
          placeholder: "#PR, proposal 194, branch or title",
          count: (at: number, of: number): string => `${at}/${of}`,
          none: "No match",
          close: "Close the search",
        },
        baseStacks: (n: number): string => `${n} stacks on the base`,
        top: "top",
        fork: "fork",
        offReason: (reason: string, at: string, relation: string, base: string): string =>
          ({
            "old-line": `old line: ${relation} against ${at}`,
            unread: `not compared with ${at}`,
            "no-base": `base ${base} is the branch of no open, merged or closed PR`,
            "not-taken": `not taken at the fork at ${at}`,
            above: `on off-chain ${at}`,
            cycle: "declared bases form a cycle",
          })[reason] ?? reason,
        offMissing: (base: string, proposal: number | null): string =>
          `${proposal === null ? `Base ${base}` : `Base ${base}, registered by #${proposal},`} is no proposal's impl branch and no open PR's head: register a proposal for it or open a PR from it first.`,
        offClaimed: (base: string, proposal: number, pr: string): string =>
          `Base ${base} left the graph when #${proposal} registered merged ${pr}: register on #${proposal} the branch still on the chain instead.`,
        via: (state: string, n: number): string => `via ${state} #${n}`,
        viaClosedTitle: (n: number): string =>
          `The declared base is the branch of #${n}, closed without merging: this layer still carries #${n}'s commits, and a restack onto the layer below drops them.`,
        viaMergedTitle: (n: number): string =>
          `The declared base is the branch of #${n}, merged since: the chain goes on from #${n}'s own base.`,
        stale: "stale",
        staleTitle: (behind: number): string =>
          `The layer below moved on ${behind} commits after this one forked inside it: still on the chain, waiting for a restack.`,
        staleBase: (base: string, behind: number): string =>
          `behind ${base} by ${behind} — needs restack`,
        staleBaseTitle: (base: string, behind: number): string =>
          `${base} moved on ${behind} commit${behind === 1 ? "" : "s"} after this stack forked from its history: the whole stack is still on the chain, waiting for a restack onto ${base}'s tip.`,
        noProposal: "no proposal",
        proposalRef: (n: number): string => `proposal #${n}`,
        ahead: (n: number): string => `+${n}`,
        aheadTitle: (n: number, base: string): string => `${n} commits on top of ${base}`,
        relation: {
          same: "same",
          ahead: "ahead",
          behind: "behind",
          diverged: "diverged",
          unknown: "unknown",
        } as Record<string, string>,
        originTitle: (origin: string, n: number, relation: string): string =>
          `PR #${n} on ${origin}, same branch: ${relation}`,
        mergedFoldShow: (n: number): string =>
          `${n} merged proposal${n === 1 ? "" : "s"} not shown — show`,
        mergedFoldHide: (n: number): string => `Hide the ${n} merged proposal${n === 1 ? "" : "s"}`,
        mergedFoldTitle:
          "Merged proposals off the chain are done; they are folded so the lists show what still needs a hand",
        segments: {
          noRoadmap: "No roadmap",
          openRoadmap: "Open the roadmap",
          prs: (n: number): string => `${n} PR${n === 1 ? "" : "s"}`,
          folded: (n: number): string =>
            `${n} PR${n === 1 ? "" : "s"} folded — click the roadmap above to show them`,
        },
        offSection: "Off the chain",
        offSectionHint:
          "Drawn on the graph but not on the chain, each with the reason: an old line, a branch not taken at a fork, or a layer on one of those.",
        detached: "PRs the graph cannot draw",
        detachedHint:
          "Their declared base leads to neither the base branch nor any open PR — not even through merged or closed PRs — or the bases form a cycle. This is not the same as off the chain.",
        unplaced: "Proposals whose impl is not on the graph",
        deploymentsOff: "Deployments on no layer",
        deploymentsOffHint:
          "The commit it runs could not be read (a deployment without a url reports none), or compares with no layer on the graph (for instance a commit only on some machine's local deployment line).",
        deploymentTitle: (
          id: string,
          commit: string,
          describe: string | null,
          ahead: number | null,
        ): string =>
          `Deployment ${id} runs ${describe ?? commit}${ahead !== null && ahead > 0 ? `, ${ahead} commits past this layer` : ""}`,
        deploymentUnread: "commit not read",
        unplacedHint:
          "The impl is registered but is on no node of the graph; each line says why — merged, already in the base branch, closed, open on another repository, an open PR here carries its branch (the registration names the other one), or not read (an impl branch whose head is not on the delivery repository, or a PR that could not be read).",
        unplacedReason: (reason: string, at: string, into: string, base: string): string =>
          ({
            counterpart: `${at} carries its branch`,
            merged: `merged into ${into}`,
            "in-base": `already in ${base}`,
            closed: "closed",
            "open-elsewhere": "open on another repository",
            unread: "not read",
          })[reason] ?? reason,
        empty: "No open PRs on the delivery repository; the graph is the base alone.",
        focusMissing: (n: number): string =>
          `Proposal #${n} has no impl PR registered, or its impl PR is not on the delivery repository.`,
        checkedAt: (when: string): string => `read ${when}`,
        summary: (nodes: number, onChain: number): string =>
          `${nodes} PRs, ${onChain} on the chain`,
        openPr: "Open on GitHub",
        branchNode: "branch",
        branchNodeTitle: "An impl branch with no PR opened yet",
        deploy: {
          menu: "Deploy",
          menuTitle: "Deploy this PR's head",
          to: (name: string): string => `Deploy to ${name}`,
          dockOpen: (pr: string, name: string): string => `Show the deploy of ${pr} to ${name}`,
          dockDismiss: "Dismiss",
          dockTitle: "Deploys",
          none: "This organization has no deploy Action yet: a company workflow contributes one (penguin org workflow put)",
          loadFailed: "Deploy Actions could not be read",
          title: (name: string): string => `Deploy to ${name}`,
          what: (pr: string, head: string): string =>
            `Runs the deploy Action on the server, for ${pr} at ${head}.`,
          action: "Action",
          close: "Close",
          running: "Deploying…",
          succeeded: "Deployed",
          failed: (exit: number | null, error: string | null): string =>
            `Deploy failed${exit === null ? "" : ` (exit ${exit})`}${error === null ? "" : `: ${error}`}`,
          refused: (reason: string): string => `Deploy refused: ${reason}`,
          noOutput: "(no output yet)",
          keepsRunning:
            "Closing this dialog does not stop the deploy; it stays in the corner, and a click brings it back.",
        },
      },
    },
  },
  /**
   * The status bar along the bottom of the shell (the admin's own harness view): the
   * machine on the left, the harness on the right. The three right-side labels are the
   * user's own field names and stay the same words in both languages.
   */
  statusBar: {
    /** The bar's left side — the machine the user is working on. */
    cpu: "CPU",
    memory: "Memory",
    /** The CPU read while the sampler's first window is still open. */
    measuring: "measuring",
    /** The memory pair, e.g. `6.2 / 16 GB`. */
    memoryOf: (used: string, total: string): string => `${used} / ${total} GB`,
    cpuTooltip: "Whole-machine CPU utilization of the machine you are working on",
    memoryTooltip: "Used / total memory of the machine you are working on",
    /** The session counts. The format is the user's own and stays identical in both languages. */
    sessions: (running: number, all: number): string => `session: ${running} / ${all}`,
    sessionsTooltip: "Running across every machine / the Sessions you have opened",
    /** The list the counts open. */
    listTitle: "Running / viewed Sessions",
    listEmpty: "No running or viewed Sessions right now",
    /** The one-time mark a Session the user has opened carries once it goes idle. */
    markedIdle: "Went idle",
    runningLabel: "Running",
    idleLabel: "Idle",
    remove: "Stop keeping this Session",
    removeHint: "Stop keeping it; the opened count goes down by one with it",
  },
  report: {
    action: "Report",
    title: "Report a problem",
    lead: "This may be a defect in PenguinHarness, or it may come from the network, a model provider or a connected machine. If you think PenguinHarness is at fault, filing an issue on GitHub helps improve this open-source project.",
    check:
      "Keys, tokens and personal paths are taken out of the report; still check it for anything private before you send it.",
    label: "Report",
    copy: "Copy",
    copied: "Report copied",
    copyFailed: "Could not copy; select the report and copy it by hand",
    fileIssue: "File an issue on GitHub",
    crashed: "[Error]: this part of the page could not be shown",
    reload: "Reload",
  },
  errors: {
    networkError: "Network error, please check your connection",
    notTheServer: {
      page: (status: number) =>
        `A web page came back (HTTP ${status}) instead of the server's answer — the dev server or reverse proxy in front of it did not forward this request.`,
      proxy: (status: number) =>
        `A proxy answered (HTTP ${status}) and the request never reached the server. Local and LAN addresses should bypass the proxy.`,
      other: (status: number, type: string) =>
        `What came back is not the server's answer (HTTP ${status}${type === "" ? "" : `, ${type}`}).`,
    },
    /** The error boundary's fallback: the page failed to render. */
    renderFailed: "This page failed to render.",
    renderFailedHint:
      "Reloading usually recovers it; if it keeps happening, the details are in the browser's developer tools.",
    reload: "Reload",
    modelCredentialMissing: (modelId: string) =>
      `Model ${modelId} has no API key yet — configure it on the Models page first`,
    noDefaultModel: "This project has no default model yet — add one on the Models page first",
    /** Localized text for the common server error codes (server error messages are English-only); looked up by ApiError.code in apiErrorText, falling back to the raw message for unmapped codes. */
    byCode: {
      head_moved: "This PR's head has moved: refresh the graph before deploying.",
      deploy_busy: "This deploy is already running: wait for it to finish.",
      invalid_credentials: "Incorrect username or password.",
      too_many_attempts: "Too many failed sign-in attempts. Try again shortly.",
      password_mismatch: "The current password is incorrect.",
      invalid_password: "Password must be at least 8 characters.",
      admin_required: "Only an admin can perform this operation.",
      theme_invalid: "The theme pack did not pass the checks.",
      theme_id_reserved:
        "That id belongs to a built-in theme. Give the pack another id in pack.json, then import it.",
      theme_exists: "This server already has a theme pack with that id.",
      theme_too_large: "The theme pack is over the import limits.",
      theme_api_unsupported: "This theme pack was written for a newer version of the app.",
      theme_builtin: "A built-in theme pack cannot be removed.",
      theme_not_found: "That theme pack no longer exists.",
      themes_unavailable:
        "This server's build carries no built-in theme pack sources, so theme packs cannot be imported or exported for now.",
      desktop_single_user: "The desktop app is single-user; user management is unavailable.",
      not_found: "This resource does not exist, or you do not have access.",
      trace_body_not_found: "This part is no longer in the conversation's Trace.",
      machine_refused: "The machine refused this read.",
      machine_no_answer: "The machine didn't answer.",
      machine_not_found: "This machine is not on the Project's machine list.",
      machine_outdated: "The machine runs an older version; update it on the Machines page.",
      plugin_not_installed: "Nothing of this plugin is left on this agent.",
      workbench_disabled:
        "This workbench is turned off. You can turn it on under Plugins › Workbenches in the agent's settings.",
      machine_answered: "The machine's answer could not be used; try again.",
      trace_changed: "The conversation's Trace kept changing while it was read; try again.",
      internal: "The server hit an internal error. Please try again shortly.",
      agent_not_found: "This agent no longer exists.",
      job_running: "A job is running on that machine; wait for it to finish.",
      password_refused:
        "That machine refused the saved password. Enter it again in its SSH settings; saving it retries.",
      not_kept_connected:
        "This server does not keep that machine connected, so there is nothing to reconnect. Start it instead.",
      unknown_agent: "That agent does not exist in this Project.",
      agent_exists: "This agent id is already taken.",
      agent_deleting: "This agent is being deleted.",
      project_exists: "This Project id is already taken.",
      project_not_found: "This Project no longer exists, or you do not have access.",
      modelscope_refresh_failed:
        "ModelScope authorization could not be renewed after repeated attempts. Re-authorize it on the Models page.",
      cannot_delete_last_project: "This is the last Project and cannot be deleted.",
      user_exists: "This username is already taken.",
      user_not_found: "This user no longer exists.",
      cannot_delete_admin: "The built-in admin cannot be deleted.",
      member_not_found: "This user is not a member of the Project.",
      already_member: "This user is already a member of the Project.",
      already_owner: "This user is already an owner of the Project.",
      memory_import_confirm_required:
        "This import would overwrite or delete memories. Confirm it to continue.",
      schedule_exists: "A scheduled task with this name already exists.",
      schedule_not_found: "This scheduled task no longer exists.",
      model_not_addable:
        "This group carries its built-in models only; add the model under a custom group.",
      penguin_go_protocol_fixed: "Penguin Go always uses the MMSP protocol; it cannot be changed.",
      model_not_routable:
        "This model ID cannot be routed: a vendor group routes a model by the vendor prefix its ID begins with (gpt-, claude-, gemini-, glm-, kimi-, deepseek-, minimax-). Add the model under a custom group and pick or detect its protocol.",
      unknown_skill: "This skill is not in the selected directory.",
      unknown_plugin: "This plugin is not in the plugin library.",
      goal_plugin_not_installed:
        "Goal mode needs the goal plugin — install it on this agent from the plugin library, and switch its hook package on.",
      prompt_hook_not_installed:
        "This agent no longer has the hook package a switch needs, or its hooks are off. Turn the switch off, or install its plugin again.",
      skill_too_large: "This skill directory exceeds the import limits.",
      hook_too_large: "This hook package exceeds the import limits.",
      workbench_too_large: "This workbench's source exceeds the export limits.",
      benchmark_busy:
        "This Benchmark is being evaluated: a run under its .jobs/ has not finished, and overwriting it now would let that evaluation go on writing into the new copy. Overwrite it once the evaluation ends.",
      file_not_found: "This file no longer exists.",
      not_pending: "This steering message already reached the model and can no longer be recalled.",
      follow_up_started: "This follow-up already started and can no longer be recalled.",
      file_too_large: "The file is too large.",
      too_many_files: "Too many files attached to one message.",
      payload_too_large: "The request is too large.",
      dir_not_absolute: "The directory must be an absolute path.",
      dir_not_found: "That directory does not exist or is inaccessible.",
      dir_permission_denied: "Reading that directory is not allowed.",
      dir_write_denied: "Creating anything in that directory is not allowed.",
      not_a_dir: "That path is not a directory.",
      path_not_found: "That path does not exist.",
      reveal_failed: "Could not open the folder.",
      workspace_missing: "This Session's Workspace no longer exists.",
      workspace_not_found: "That Workspace does not exist, or is not a directory.",
      session_not_found: "This Session no longer exists, or you do not have access.",
      session_forbidden: "You do not have access to this Session.",
      session_deleting: "This Session is being deleted.",
      approval_not_found: "This approval request was already answered, or is no longer valid.",
      process_not_found: "This background process already exited, or was removed.",
      process_running: "This background process is still running — stop it before removing it.",
      memory_file_not_found: "This memory file no longer exists.",
      memory_scope_not_found: "This memory scope no longer exists.",
      task_in_progress: "This Session already has a task running.",
      compacting: "This Session is compacting its context and is not accepting new input.",
      shutting_down: "The server is shutting down. Please try again shortly.",
      platform_rate_limited:
        "Too many platform authorization requests. Try again when the countdown ends.",
      // The three "cannot compact" reasons each have their own server code, so each keeps its
      // own explanation here — collapsing them into one sentence would tell a user who just
      // compacted that they have never spoken.
      compaction_not_configured: "This agent does not have context compaction configured.",
      same_model: "This conversation is already on that model.",
      model_not_configured: "That model is not in this Project's model configuration.",
      model_unavailable:
        "That model cannot be used yet (it may have no API key) — configure it on the Models page first.",
      nothing_to_compact:
        "There is nothing to compact in the current context yet (no completed conversation turn).",
      already_compacted:
        "The context was just compacted and nothing has been said since — no need to compact again.",
      version_conflict: "The snapshot's version is not newer than the current one.",
      invalid_title: "The title is invalid.",
      invalid_proxy_url:
        "Invalid proxy address — use an http(s):// or socks5:// proxy URL, or host[:port].",
      invalid_image_compression:
        "Invalid compression threshold — use a whole number of MB inside the allowed range.",
      invalid_trace: "This file is not a valid Trace file.",
      trace_not_found: "This Trace file no longer exists.",
      trace_session_exists:
        "This agent already has a Session with that id; a duplicate Trace cannot be imported.",
      feishu_secret_required: "App Secret is required.",
      feishu_not_bound: "This Session has no Feishu binding yet.",
      feishu_no_chat: "No Feishu message received yet — message the bot once in Feishu first.",
      feishu_send_failed: "Sending the Feishu message failed.",
      telegram_token_required: "Bot Token is required.",
      telegram_token_invalid: "The Bot Token is malformed: it looks like <digits>:<secret>.",
      telegram_not_bound: "This Session has no Telegram binding yet.",
      telegram_no_chat:
        "No Telegram message received yet — message the bot once in Telegram first.",
      telegram_send_failed: "Sending the Telegram message failed.",
      discord_token_required: "Bot Token is required.",
      discord_token_invalid:
        "The Bot Token is malformed: it looks like three dot-separated segments, as copied from the developer portal.",
      discord_not_bound: "This Session has no Discord binding yet.",
      discord_no_chat: "No Discord message received yet — message the bot once in Discord first.",
      discord_send_failed: "Sending the Discord message failed.",
      wechat_no_chat: "No WeChat message received yet — message the bot once in WeChat first.",
      wechat_send_failed: "Sending the WeChat message failed.",
      wechat_needs_recent_message:
        "WeChat is not accepting messages from the bot right now — message the bot in WeChat first, then send the test message.",
      another_channel_enabled:
        "Another channel's connection is enabled on this conversation: disable it first.",
      // Deliberately names nothing about the other conversation: it may live in a Project
      // this user cannot see, and the remedy does not depend on knowing which one it is.
      account_enabled_elsewhere:
        "This bot's connection is enabled on another conversation: turn it off there first.",
      messaging_disable_before_clear:
        "Disable this channel's connection before clearing its credential.",
      messaging_disable_before_scan:
        "Disable this channel's connection before rebinding it by scan.",
      company_mode_off: "Company mode is turned off on this server.",
      org_not_found: "This organization no longer exists.",
      org_exists: "That organization id is already taken.",
      org_invalid:
        "This organization's configuration needs repair; it accepts no changes until then.",
      invalid_org_id:
        "Invalid organization id: 2–64 characters, a lowercase letter first, then lowercase letters, digits or underscores.",
      employee_not_found: "That Agent is not an employee of this organization.",
      employee_exists: "That Agent is already an employee of this organization.",
      calendar_event_exists: "A calendar event with that name already exists.",
      calendar_event_not_found: "That calendar event no longer exists.",
      desk_unavailable: "The desk session could not be opened.",
      agent_employed:
        "This agent is still an employee of an organization: make it leave in company mode, then delete it.",
      agent_folder_busy:
        "Another program has a file in this agent's folder open, so the folder could not be moved and nothing was deleted. Close that program and try again.",
      ticket_not_found: "That ticket no longer exists.",
      ticket_invalid: "This ticket file needs repair; it accepts no changes until then.",
      ticket_session_failed: "The ticket session could not be started.",
      handbook_file_not_found: "That document no longer exists.",
      handbook_index_required: "The handbook index (README.md) cannot be deleted.",
      browser_unavailable:
        "The browser is not available right now: the built-in browser needs the PenguinHarness desktop app open, and your Chrome needs the PenguinHarness Browser extension connected.",
      source_not_found: "That browser profile was not found.",
      import_declined: "The import was not allowed in Chrome.",
      extension_outdated:
        "The PenguinHarness Browser extension in Chrome is too old for this. Update it and try again.",
      shell_unreachable: "The desktop app could not be reached.",
      timeout: "That took too long. Try again.",
    },
  },
};
