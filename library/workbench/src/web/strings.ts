export const workbenchStrings = {
  workbenches: {
    frameUnavailable: "无法打开隔离页面，或页面已停止响应。",
    configureOnMachine: "请在运行这个工作台的机器上配置模型。",
    openBeforeConfiguring: "请先打开工作台，再配置模型。",
    title: "工作台",
    count: (n: number) => `${n} 个工作台`,
    open: "打开工作台",
    /** The Agent-wide switch on the Plugins tab's Workbenches sub-page, and what it does. */
    enableAll: "启用工作台",
    enableAllHint:
      "关闭后，这个 Agent 的所有工作台都会停用：对话页和应用中心不再显示它们，页面也打不开。每个工作台的开关、数据和历史版本都会保留，重新打开即恢复原样。",
    /** One workbench's own switch (its accessible name). */
    enableOne: (name: string) => `启用 ${name}`,
    /** The word beside a workbench's own switch, which flips it too. */
    enableLabel: "启用",
    /** Why a workbench's switch is greyed: the Agent-wide one is off. */
    offByAll: "「启用工作台」已关闭，先打开它",
    /** The full-page route of a switched-off workbench. */
    offPage: "这个工作台已关闭。可以在 Agent 设置的「插件 › 工作台」里打开它。",
    noMatches: "没有匹配的智能体。",
    searchAgents: "搜索智能体",

    reload: "重新加载",
    /**
     * 「用 AI 修复」's prompt for a workbench whose files do not load, written into the new chat's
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
        `Agent \`${w.agentId}\` 的工作台 \`${w.id}\`${w.name === w.id ? "" : `（「${w.name}」）`}加载失败${
          w.machine === null
            ? ""
            : w.machine.label === null
              ? "（它在一台已连接的机器上，本对话也在那台机器上运行）"
              : `（它在已连接的机器「${w.machine.label}」上，本对话也在那台机器上运行）`
        }。它的目录是 \`<app_data_dir>/agents/${w.agentId}/agent_state/workbenches/${w.id}/\`。`,
        `加载错误原文：\n${w.error}`,
        "加载是指服务端在宿主固定的选项下严格检查工作台的 `index.ts` 及其引入的全部文件（含 `ui/` 下的 TSX 页面）：`strict`、NodeNext，`@types` 只用服务端随附的 `@types/node`，不读目录里的 `tsconfig.json`。任何一条诊断都会使加载失败，上次加载成功的版本继续提供服务。保存目录里的任一文件即重新加载；目录里的 `.build/status.json` 记录最近一次加载的结果（`ok`、`error`、`hints`），每次改动后都要读它确认。工作台的目录布局与宿主接口见 `penguin-plugin` Skill。",
        "请查明它为什么加载不了。如果错误出自平台提供的部分，而不是工作台自己的代码——缺少 Node 或 TypeScript 的声明（例如 TS2688，找不到 `node` 的类型定义文件）、宿主类型（`.harness/plugin.d.ts`）、PenguinHarness 的打包——请直接说明，不要改动任何东西，并建议我把它作为 PenguinHarness 的问题报告。",
        "否则请修复工作台的代码。改动它的文件之前，先告诉我你打算改什么。",
      ].join("\n\n"),
    /** 「用 AI 修复」 could not read the Agents it picks the default one from: the failure's words follow. */
    repairAgentsFailed: (reason: string) => `没能读取接手修复的 Agent：${reason}`,
    history: "历史",
    /** The full-page route while it is still finding out which page it should show. */
    loadingPage: "正在打开页面…",
    noHistory: "还没有记录过版本。",
    current: "当前",
    restore: "恢复",
    restoreTitle: "恢复版本",
    /** History holds the versions that loaded, so only edits that never loaded are lost; the state file is data and stays. */
    restoreConfirm: (revision: string) =>
      `恢复到版本 ${revision}？工作台的文件会换成该版本并立即重新加载，数据（state.json）保持不变；从未成功加载过的改动会丢失。`,
    remove: "移除",
    /** The full page's way out to the app's window (the one it was opened from, or a new one). */
    exitToWindow: "退出全屏（回到应用窗口）",
    exitFullPageButton: "退出全屏",
    exitBallTuck: "收起到边缘",
    exitBallShow: "显示退出按钮",
    retryHistory: "重试",
    exitHint: (palette: string | null): string =>
      palette === null ? "打开命令面板可退出全屏。" : `按 ${palette} 打开命令面板可退出全屏。`,
    noSuchPage: "这个工作台不存在或没有页面。",
    removeConfirm: "删除这个工作台及其数据？历史版本将不再列出。",
    removeYes: "确认移除",
    removeNo: "取消",
    importTitle: "导入工作台",
    importChatTitle: "推荐：让 Agent 在对话中导入",
    importChatWhy: "Agent 会通读来源、审查页面与服务端代码，再把工作台装到该 Agent 上并重新加载。",
    importSourceLabel: "工作台来源",
    importSourceHint: "支持网页 / GitHub 仓库或目录 / 本地路径 / 其他生态的安装命令 / 一段描述",
    importSourcePlaceholder: "https://…、git 仓库、/path/to/workbench 或一段描述",
    /** Preview placeholder shown in the generated prompt before a source is entered. */
    importSourceToken: "<来源>",
    importPromptLabel: "发送给 Agent 的 Prompt（预览）",
    /** Per-source lead sentence of the generated import prompt; composed with importPromptTail by buildWorkbenchImportPrompt (the agents feature's workbench-import.ts). */
    importPromptLead: {
      webUrl: (s: string): string => `请阅读这个网页，并导入其中的工作台：${s}。`,
      repoUrl: (s: string): string =>
        `请获取这个仓库或目录（git clone 或直接抓取），找到其中含 package.json 的工作台目录并导入：${s}。`,
      localPath: (s: string): string => `请直接读取这个本地路径下的工作台文件并导入：${s}。`,
      command: (s: string): string =>
        `这是一条其他生态的安装命令，请不要直接执行：先解读它会安装什么，从对应的仓库或注册表获取相同内容，再作为工作台导入：${s}。`,
      reference: (s: string): string =>
        `请根据这个引用或描述找到对应的来源（仓库、插件市场或文档页），并导入为工作台：${s}。`,
    },
    /** The fixed tail joined after the lead (the agents feature's workbench-import.ts): the review step, the package layout and the install target, named by Project and Agent id. */
    importPromptTail: (projectId: string, agentId: string): string =>
      [
        "安装前先完整阅读来源中的每一个文件。工作台的页面在应用内运行，服务端处理器在本服务器上运行，所以要审查它有没有外传数据、运行用不到的命令或访问自身目录之外的内容；发现任何可疑之处就停下来告诉我，不要安装。",
        `确认安全后，按 penguin-plugin Skill 的包布局（package.json 的 penguin.modules、index.ts 与 ui/）整理它，放进 Project「${projectId}」中 Agent「${agentId}」的 agent_state/workbenches/<id>/ 目录（目录名即工作台 id），重新加载并确认加载成功，最后向我说明它做什么、带来哪些页面。`,
      ].join("\n"),
    importCopyPrompt: "复制 Prompt",
    importOpenChat: "打开新对话",
    importUploadTitle: "上传工作台 zip",
    importUploadDesc:
      "zip 根目录为 package.json，或仅含一个内含它的顶层目录（目录名即工作台 id）；不含 state.json、隐藏文件与 node_modules。",
    importUploadAction: "选择 zip 文件",
    importUploading: "上传中…",
    importDoneToast: "工作台已导入",
    importOverwriteTitle: "覆盖已有工作台",
    importOverwriteBody: (name: string): string =>
      `工作台「${name}」已存在，覆盖将替换其源码；数据（state.json）保留。加载成功过的版本仍可从历史恢复，从未加载成功的本地改动会丢失。确认继续？`,
    /** An import whose files were written but did not load: the load's own error follows. */
    importLoadFailedToast: (error: string): string => `工作台已导入，但加载失败：${error}`,
    importOverwriteAction: "覆盖导入",
    /** The row's More menu: downloads the workbench's source as a zip. */
    exportWorkbench: "下载到本地（ZIP）",
    /** The row's text button: opens the workbench beside a new chat. */
    openAction: "打开",
    /** The row's "⋯" button, which holds its other actions. */
    more: "更多",
    /** The More menu's row that lists the recorded versions. */
    historyAction: "历史版本",
    /** Removal in a running app's row menu, where a bare "remove" would read as closing the app. */
    removeWorkbench: "移除工作台",
    /** A full page's command in the palette: the app, then what it does. */
    paletteAction: (app: string, action: string): string => `${app}：${action}`,
    /** The full page's way out when it was opened from the App Center. */
    exitToAppCenter: "退出全页模式（回到应用中心）",
  },
  appCenter: {
    title: "应用中心",
    loading: "加载中…",
    emptyTitle: "应用中心还是空的",
    empty: "工作台是 Agent 托管、嵌在对话旁的页面。Agent 创建的工作台会出现在这里。",
    /** A tile whose current files failed to load: it still opens, and its menu shows the error. */
    broken: "加载失败",
    /** A live tile whose latest reload failed: the prior instance keeps serving. */
    brokenServing: "重新加载失败（上一版本运行中）",
    /** A tile whose app is still being built: it opens once the build is done. */
    building: "构建中",
    /** A tile whose app is running behind the grid, its window minimized. */
    running: "运行中",
    /** The hint of a building or failed tile: why it does not open, or where its error is. */
    buildingTip: (title: string, agent: string) =>
      `${title}，来自 ${agent}。构建中，完成后即可打开`,
    failedTip: (title: string, agent: string) =>
      `${title}，来自 ${agent}。加载失败，菜单中可查看错误`,
    failedServingTip: (title: string, agent: string) =>
      `${title}，来自 ${agent}。重新加载失败，上一版本仍在运行，菜单中可查看错误`,
    /** A tile's accessible name: the title it shows, then its Agent and, when it has one, its state. */
    tileName: (title: string, agent: string, state: string | null) =>
      state === null ? `${title}，${agent}` : `${title}，${agent}，${state}`,
    /** A system app's tile (lib/system-apps.ts): its accessible name, with its state. */
    systemTileName: (title: string, state: string | null = null) =>
      state === null ? `${title}，系统应用` : `${title}，系统应用，${state}`,
    /** Under the system apps' tiles while no Agent has an app here: what a workbench is. */
    workbenchesEmptyTitle: "还没有 Agent 的应用",
    /** A folder's accessible name: its apps, and how many of them are running. */
    folderName: (name: string, count: number, running: number) =>
      `${name}，分组，${count} 个应用${running > 0 ? `，${running} 个运行中` : ""}`,
    /** The name a new folder is given: two tiles dropped together, or the dialog's starting name. */
    newFolder: "新建分组",
    /** The page header's button that opens the new-folder dialog. */
    hiddenWorkbenches: "已隐藏的工作台",
    noHiddenWorkbenches: "没有隐藏的工作台。",
    restoreWorkbench: "恢复显示",
    newFolderAction: "新建分组",
    menu: {
      open: "打开",
      openFullScreen: "全屏打开",
      moveTo: "移动到…",
      moveForward: "向前移动",
      moveBackward: "向后移动",
      removeFromFolder: "移出分组",
      removeFromAppCenter: "从应用中心移除",
      viewInSettings: "在 Agent 设置中查看",
      showError: "查看错误",
      rename: "重命名",
      dissolve: "解散分组",
      restoreDefault: "恢复默认排列",
      /** Opens the new-folder dialog: the empty space's first row, and the first row of "Move to…". */
      newFolder: "新建分组…",
      /** The first row of the "Move to…" page, back to the menu. */
      back: "返回",
      /** "Move to…": the folders it can join, then the apps it can make a new folder with. */
      toFolders: "移入分组",
    },
    restoreTitle: "恢复默认排列",
    restoreBody: "应用中心将回到默认顺序：你的排序与分组都会清除，应用本身不受影响。",
    restoreConfirm: "恢复默认",
    renameTitle: "重命名分组",
    folderNameLabel: "分组名称",
    folderNameHint: "最多 40 个字符",
    /** The new-folder dialog: a name, and the apps to put in it. */
    newFolderTitle: "新建分组",
    newFolderApps: "放入的应用",
    /** An app already in a folder: picking it takes it out of that one. */
    newFolderInFolder: (name: string) => `在「${name}」中，选中后移入新分组`,
    newFolderCreate: "创建",
    errorTitle: (title: string) => `${title} 加载失败`,
    /** A failed tile with no recorded message (an older status file). */
    errorUnknown: "没有记录错误信息。打开应用可查看它的加载状态。",
    /** The windowed app's title bar. */
    windowClose: "关闭",
    windowFullScreen: "全屏打开",
    /** A system app's full page: its way out, back to the app's window where the page is now. */
    exitToWindow: "退出全页模式（回到应用窗口）",
    /** The "Remote machine apps" folder: the other machines' apps, read only once it is opened. */
    remoteFolder: "远程机器应用",
    /** Its tile's accessible name: how many machines it holds, and that it reads them when opened. */
    remoteFolderName: (machines: number) => `远程机器应用，${machines} 台机器，打开后读取`,
    /** A machine's section in the remote folder when it shows no apps, and why. */
    remoteOffline: "未连接",
    remoteFailed: "读取失败",
    remoteEmpty: "没有应用",
    /** The search box over the grid: it filters by name, across folders. */
    searchLabel: "搜索应用",
    searchPlaceholder: "搜索应用",
    searchResults: "搜索结果",
    searchEmpty: "没有匹配的应用",
    /** The row of the apps opened last, over the grid. */
    recent: "最近使用",
    /** The grid's own section, under the recent row. */
    allApps: "全部应用",
    /** Machines whose apps could not be read just now: what they last showed stays on the grid. */
    machinesOffline: (names: string) => `暂时无法连接：${names}。已缓存的内容仍可查看。`,
    /**
     * What an old Evaluation Center address (`/benchmark…`) leaves on the App Center when no Agent
     * here has the Self-Evolution Workbench: the notice, and its action, which installs it on the
     * default Agent and opens it.
     */
    legacyBenchmark: {
      notice: "评估中心已改为默认 Agent 的应用「自进化工作台」，本 Project 中还没有 Agent 装有它。",
      install: "安装到默认 Agent",
    },
    aiCreateTitle: "用 AI 创建应用",
    aiCreateDescription: "选定的 Agent 会做一个 Workbench，并让它出现在应用中心。",
    aiCreatePlaceholder: "描述你想要的应用，例如：一个记录每日待办的看板",
    /** The fixed instruction after the user's draft: an app of the Agent's own, a plugin package with a workbench, shown here. */
    aiCreateTail:
      "请把它做成你自己的应用，不要另建独立项目：先按 web-design Skill 定下界面，再按 penguin-plugin Skill 把它做成带工作台（Workbench）的插件包，安装到当前 Agent 上，检查它能正常加载、并且在应用中心有它的图标。完成后告诉我它的名称。",
    aiCreateExamples: {
      board: {
        label: "每日待办看板",
        description: "按状态分列的卡片，可新增、拖动与删除",
        prompt:
          "做一个每日待办看板：按「待办 / 进行中 / 已完成」三列放卡片，可以新增、拖动和删除，数据保存在工作台里。",
      },
      digest: {
        label: "网页摘要",
        description: "粘贴链接，由 Agent 读完给出要点",
        prompt:
          "做一个网页摘要工具：我粘贴一个链接，Agent 读完后给出三行摘要和要点，历史记录按时间倒序列出。",
      },
      expenses: {
        label: "报销登记",
        description: "表单、按月汇总与导出",
        prompt: "做一个报销登记工具：填写日期、金额、类别和备注，按月汇总，可以导出 CSV。",
      },
    },
  },
};
