/**
 * The Storage page's UI copy: its own zh and en tables, outside the app dictionaries. Read as `S`
 * inside this folder: the face's live view (`defineStrings` in @prismshadow/penguin-web-plugin)
 * answers from the table of the language on screen, so components keep reading `S.storage.*` at
 * render time and a language switch still reaches them. A new string is added here, to both
 * tables, and nowhere else — `en` is typed by `zh`, so a key missing from it is a type error.
 */
import { defineStrings } from "@prismshadow/penguin-web-plugin";

/** What became of the chats a delete was asked for (`RemoveOutcome`). */
interface DeleteCounts {
  deleted: number;
  kept: number;
  gone: number;
  failed: number;
  unsure: number;
  left: number;
}

const zh = {
  /** Settings › Storage & backup: the plugin's part of the page, and its reviews. */
  storage: {
    /** The page's name in the lists. */
    title: "存储空间",
    info: "数据占了多少空间，怎样腾出空间。",
    /** The words the page shares with the rest of the app. */
    cancel: "取消",
    stop: "停止",
    delete: "删除",
    loading: "加载中…",
    /** A chat with no title yet, as the app names it everywhere. */
    untitledChat: "新对话",
    firstMeasurement: "正在测量存储空间…",
    unavailable: "还没有可用的测量结果。",
    /** The bar's and its legend's accessible name. */
    usageLabel: "空间占用",
    /** Beside the total: an admin's is all of the server's data, a member's their Projects'. */
    measuredAt: (when: string): string => `${when}测量`,
    mineMeasuredAt: (when: string): string => `你的 Project，${when}测量`,
    measuring: "正在测量…",
    refresh: "重新测量",
    /** One muted line under the bar: why the last measurement did not finish. */
    measureFailed: (reason: string): string => `上次测量没有完成：${reason}`,
    loadFailed: (reason: string): string => `无法读取空间占用：${reason}`,
    categories: {
      traces: "Trace",
      agentState: "Agent State",
      workspaces: "临时工作区",
      scratchpads: "草稿区",
      caches: "缓存",
      logs: "日志",
      plugins: "程序与插件",
      other: "其他",
    },
    /** The plugin's second part, by its name in the lists. */
    byProjectAndFolder: "按 Project 和文件夹看",
    byProject: "按 Project",
    noProjects: "没有可以进入的 Project",
    /** An admin's one row for the Projects of other users: how many, never their names. */
    otherProjects: (n: number): string => `其他用户的 Project（${n} 个）`,
    byFolder: "按文件夹",
    copyPath: "复制路径",
    reveal: "在文件夹中显示",
    /** An admin's fold over the data root's top-level entries that are not Projects. */
    serverFiles: "服务端文件",
    /** Free up space: a row per way. The amounts are the most each can give back. */
    free: {
      title: "腾出空间",
      temp: "缓存与临时文件",
      review: "查看并清理",
      amount: (size: string): string => `最多可腾出 ${size}`,
      nothing: "没有可腾出的空间",
      noOldChats: "没有闲置的对话",
      unknown: "大小未知",
      /** The button's words before the count of those chats. */
      oldChats: "30 天没动的",
      allChats: "全部",
      allChatsLabel: "管理全部对话",
      archived: "已归档对话",
      archivedHint: "找回来，或处理程序开的对话。",
      open: "打开",
      openArchived: "打开已归档对话",
    },
    cleanTemp: "清理临时文件",
    cleanTempHint: "没人用的草稿区、临时工作区与缓存，删除前先核对。",
    /** Its page's line. */
    cleanTempInfo: "只列出可以再生的文件，删除前先在这里核对。",
    cleanOld: "清理旧对话",
    cleanOldHint: "30 天以上没有活动的对话，要删哪些由你勾选。",
    manageSessions: "管理对话",
    manageSessionsHint: "按大小、时间和 Agent 挑选，永久删除。",
    /** Both reviews: the list's words, the foot, and the delete. */
    selectAll: "全选",
    deselectAll: "取消全选",
    /** The same two buttons as a screen reader hears them: which group they act on. */
    selectAllOf: (group: string): string => `全选：${group}`,
    deselectAllOf: (group: string): string => `取消全选：${group}`,
    count: (n: number): string => `${n} 项`,
    select: (title: string): string => `选择「${title}」`,
    selected: (n: number, size: string): string => `已选 ${n} 项，${size}`,
    /** Over the field of a confirmation that takes many at once. */
    typeToConfirm: (what: string): string => `输入 ${what} 以确认`,
    actionFailed: (reason: string): string => `操作没有完成：${reason}`,
    /** Clean up temporary files. */
    temp: {
      /** The idle-age row: its name, what it does, and the unit after the number. */
      idleDays: "闲置天数",
      idleDaysHint: "草稿区的对话超过这么多天没有活动才会列出。",
      idleUnit: "天",
      idleDaysInvalid: (min: number, max: number): string => `请填写 ${min}–${max} 的整数`,
      reviewing: "正在测量并审阅，可能需要一会儿…",
      orphanScratchpads: "已删除对话的草稿区",
      /** A scratchpad row whose chat is gone: it has no title, and its folder's name is an id. */
      deletedChat: "已删除的对话",
      /** An idle scratchpad row in a Project the admin cannot open: its title is not theirs to read. */
      hiddenChat: "其他用户的对话",
      idleScratchpads: "闲置对话的草稿区",
      idleScratchpadsNote:
        "删除后这些对话里附带的图片与文件不再显示，继续对话时模型也找不到它的计划与附件。",
      workspaces: "孤立的临时工作区",
      agentCaches: "Agent 缓存",
      agentCachesNote: "Agent 或它的应用下次需要时会重新生成。",
      serverCaches: "服务端缓存",
      serverCachesNote: "服务端下次需要时会重新生成。",
      /** A row of theirs: the program unpacked for other machines, whose folder is named by a hash. */
      installImage: "给其他机器安装用的程序副本",
      empty: "没有可以清理的文件",
      reviewFailed: (reason: string): string => `无法审阅：${reason}`,
      confirmTitle: (n: number): string => `删除 ${n} 项？`,
      confirmBody: (n: number, size: string): string =>
        `所选的 ${n} 项将被永久删除，释放约 ${size}。`,
      /** The toast after a cleanup: what went and what it freed, then what was left and why. */
      summary: (removed: number, size: string, skipped: number, failed: number): string =>
        [
          removed > 0 ? `已删除 ${removed} 项，释放了 ${size}` : "",
          skipped > 0 ? `${skipped} 项正在使用或已不在，已跳过` : "",
          failed > 0 ? `${failed} 项没能删除` : "",
        ]
          .filter((part) => part !== "")
          .join("。"),
    },
    /** Clean up old chats and Manage chats. */
    chats: {
      agentFilter: "Agent",
      allAgents: "全部 Agent",
      listingFilter: "归档",
      listing: { all: "全部", archived: "已归档", active: "未归档" },
      /** The last-active field sits in this sentence, between its two halves; blank means any time. */
      olderBefore: "最近活动早于",
      olderAfter: "天",
      olderDays: "最近活动早于的天数",
      olderAny: "不限",
      sortFilter: "排序",
      sort: { size: "大小", age: "最近活动" },
      group: "对话",
      /** The one press that chooses every row listed. */
      selectShown: (n: number): string => `全选列出的 ${n} 个`,
      /** Under the list's heading, when that press leaves some out. */
      leftOut: (n: number): string => `置顶或正在运行的 ${n} 个不会被全选`,
      /** The foot: nothing chosen yet, then how many of those listed. */
      chooseFirst: "勾选要删除的对话",
      chosen: (n: number, of: number): string => `已选 ${n} 个，共列出 ${of} 个`,
      deleteChosen: (n: number, size: string): string =>
        n === 0 ? "删除对话" : `删除 ${n} 个对话（${size}）`,
      confirmDelete: (n: number): string => (n === 1 ? "删除对话" : `删除 ${n} 个对话`),
      pinned: "已置顶",
      archived: "已归档",
      running: "正在运行",
      truncated: (n: number): string => `只列出了前 ${n} 条`,
      empty: "没有符合条件的对话",
      loadFailed: (reason: string): string => `无法读取对话：${reason}`,
      /** Instead of a delete, when the server doesn't say when it read the list. */
      oldServer:
        "服务器的版本较旧，分不清哪些对话在勾选之后又用过，所以这里不能删除。请先更新服务器。",
      confirmTitle: (n: number): string => (n === 1 ? "删除对话？" : `删除 ${n} 个对话？`),
      confirmBody: (n: number, size: string): string =>
        `${n === 1 ? "这个对话连同它的" : `这 ${n} 个对话连同它们的`} Trace、草稿区与子会话都会被删除，释放约 ${size}，无法恢复。`,
      /** While many go: the dialog's words, and how far it is. */
      deletingTitle: (n: number): string => `正在删除 ${n} 个对话`,
      deletingBody: "可以随时停止：删掉的无法恢复，还没轮到的会保留。离开这个页面也会继续删除。",
      deleting: (done: number, of: number): string => `正在删除 ${done} / ${of}`,
      stopping: (done: number, of: number): string => `正在停止 ${done} / ${of}`,
      /** The toast after a delete: what became of every chat asked about, in the three lines it has. */
      outcome: (o: DeleteCounts): string =>
        [
          o.deleted > 0 || o.kept + o.gone + o.failed + o.unsure === 0
            ? `已删除 ${o.deleted} 个对话`
            : "",
          o.kept > 0 ? `${o.kept} 个在勾选之后有了变化，已保留` : "",
          o.gone > 0 ? `${o.gone} 个之前已被删除` : "",
          o.failed > 0 ? `${o.failed} 个没能删除，还在` : "",
          o.unsure > 0 ? `${o.unsure} 个结果不明，可能已删除或还在删除` : "",
          o.left > 0 ? `${o.left} 个没有动` : "",
        ]
          .filter((part) => part !== "")
          .join("。"),
      /** The same, when the server refused on the way: why. */
      brokeOff: (said: string, reason: string): string => `${said}。原因：${reason}`,
    },
  },

  /** The codes the storage routes answer with that the app has no words for; read after its own. */
  apiErrors: {
    desktop_shell_only: "只能在桌面应用自己的窗口里显示文件夹。",
  },
};

const en: typeof zh = {
  storage: {
    title: "Storage",
    info: "How much room the data takes, and how to make some.",
    cancel: "Cancel",
    stop: "Stop",
    delete: "Delete",
    loading: "Loading…",
    untitledChat: "New chat",
    firstMeasurement: "Measuring storage space…",
    unavailable: "No storage measurement is available yet.",
    usageLabel: "Storage used",
    measuredAt: (when: string): string => `Measured ${when}`,
    mineMeasuredAt: (when: string): string => `Your Projects, measured ${when}`,
    measuring: "Measuring…",
    refresh: "Measure again",
    measureFailed: (reason: string): string => `The last measurement did not finish: ${reason}`,
    loadFailed: (reason: string): string => `Could not read the storage usage: ${reason}`,
    categories: {
      traces: "Traces",
      agentState: "Agent State",
      workspaces: "Temporary workspaces",
      scratchpads: "Scratchpads",
      caches: "Caches",
      logs: "Logs",
      plugins: "App and plugins",
      other: "Other",
    },
    byProjectAndFolder: "By Project and folder",
    byProject: "By Project",
    noProjects: "No Projects you can open",
    otherProjects: (n: number): string =>
      n === 1 ? "1 Project of other users" : `${n} Projects of other users`,
    byFolder: "By folder",
    copyPath: "Copy path",
    reveal: "Show in folder",
    serverFiles: "Server files",
    free: {
      title: "Free up space",
      temp: "Caches and temporary files",
      review: "Review",
      amount: (size: string): string => `Frees up to ${size}`,
      nothing: "Nothing to free",
      noOldChats: "No idle chats",
      unknown: "Size unknown",
      oldChats: "Idle 30 days",
      allChats: "All",
      allChatsLabel: "Manage all chats",
      archived: "Archived chats",
      archivedHint: "Bring them back, or go through the ones programs opened.",
      open: "Open",
      openArchived: "Open archived chats",
    },
    cleanTemp: "Clean up temporary files",
    cleanTempHint: "Unused scratchpads, temporary workspaces and caches. You check the list first.",
    cleanTempInfo: "Only what can be made again is listed; check it here before it goes.",
    cleanOld: "Clean up old chats",
    cleanOldHint: "Chats idle for 30 days or more. You choose which ones go.",
    manageSessions: "Manage chats",
    manageSessionsHint: "Choose by size, age and Agent. Deleted for good.",
    selectAll: "Select all",
    deselectAll: "Deselect all",
    selectAllOf: (group: string): string => `Select all: ${group}`,
    deselectAllOf: (group: string): string => `Deselect all: ${group}`,
    count: (n: number): string => (n === 1 ? "1 item" : `${n} items`),
    select: (title: string): string => `Select ${title}`,
    selected: (n: number, size: string): string => `${n} selected, ${size}`,
    typeToConfirm: (what: string): string => `Type ${what} to confirm`,
    actionFailed: (reason: string): string => `That did not finish: ${reason}`,
    temp: {
      idleDays: "Idle days",
      idleDaysHint:
        "A scratchpad is listed once its chat has had no activity for longer than this.",
      idleUnit: "days",
      idleDaysInvalid: (min: number, max: number): string =>
        `Enter a whole number from ${min} to ${max}`,
      reviewing: "Measuring and reviewing, this can take a moment…",
      orphanScratchpads: "Scratchpads of deleted chats",
      deletedChat: "Deleted chat",
      hiddenChat: "Another user's chat",
      idleScratchpads: "Scratchpads of idle chats",
      idleScratchpadsNote:
        "Images and files attached in these chats stop showing, and a continued chat can no longer find its plans and attachments.",
      workspaces: "Orphaned temporary workspaces",
      agentCaches: "Agent caches",
      agentCachesNote: "The Agent or its apps make them again the next time they are needed.",
      serverCaches: "Server caches",
      serverCachesNote: "The server makes them again when it needs them.",
      installImage: "Copy of the app for your other machines",
      empty: "Nothing to clean up",
      reviewFailed: (reason: string): string => `Could not review: ${reason}`,
      confirmTitle: (n: number): string => (n === 1 ? "Delete 1 item?" : `Delete ${n} items?`),
      confirmBody: (n: number, size: string): string =>
        n === 1
          ? `The chosen item will be deleted permanently, freeing about ${size}.`
          : `The ${n} chosen items will be deleted permanently, freeing about ${size}.`,
      summary: (removed: number, size: string, skipped: number, failed: number): string =>
        [
          removed > 0
            ? `Deleted ${removed === 1 ? "1 item" : `${removed} items`}, freed ${size}`
            : "",
          skipped > 0
            ? skipped === 1
              ? "1 item is in use or gone and was skipped"
              : `${skipped} items are in use or gone and were skipped`
            : "",
          failed > 0
            ? failed === 1
              ? "1 item could not be deleted"
              : `${failed} items could not be deleted`
            : "",
        ]
          .filter((part) => part !== "")
          .join(". "),
    },
    chats: {
      agentFilter: "Agent",
      allAgents: "All Agents",
      listingFilter: "Archive",
      listing: { all: "All", archived: "Archived", active: "Not archived" },
      olderBefore: "Idle more than",
      olderAfter: "days",
      olderDays: "Days since last activity",
      olderAny: "Any",
      sortFilter: "Sort",
      sort: { size: "Size", age: "Last activity" },
      group: "Chats",
      selectShown: (n: number): string =>
        n === 1 ? "Select the 1 listed" : `Select all ${n} listed`,
      leftOut: (n: number): string =>
        n === 1
          ? "Select all leaves out 1 chat that is pinned or running"
          : `Select all leaves out ${n} chats that are pinned or running`,
      chooseFirst: "Tick the chats to delete",
      chosen: (n: number, of: number): string => `${n} of ${of} chosen`,
      deleteChosen: (n: number, size: string): string =>
        n === 0 ? "Delete chats" : `Delete ${n === 1 ? "1 chat" : `${n} chats`} (${size})`,
      confirmDelete: (n: number): string => (n === 1 ? "Delete chat" : `Delete ${n} chats`),
      pinned: "Pinned",
      archived: "Archived",
      running: "Running",
      truncated: (n: number): string => `Only the first ${n} are listed`,
      empty: "No chats match",
      loadFailed: (reason: string): string => `Could not read the chats: ${reason}`,
      oldServer:
        "This server is too old to tell which chats were used after you ticked them, so nothing can be deleted here. Update the server first.",
      confirmTitle: (n: number): string => (n === 1 ? "Delete chat?" : `Delete ${n} chats?`),
      confirmBody: (n: number, size: string): string =>
        n === 1
          ? `The chat will be deleted with its Trace, scratchpad and subagents, freeing about ${size}. This can't be undone.`
          : `These ${n} chats will be deleted with their Traces, scratchpads and subagents, freeing about ${size}. This can't be undone.`,
      deletingTitle: (n: number): string => `Deleting ${n} chats`,
      deletingBody:
        "You can stop at any time: what is deleted can't be brought back, the rest stays. It goes on if you leave this page.",
      deleting: (done: number, of: number): string => `Deleting ${done} of ${of}`,
      stopping: (done: number, of: number): string => `Stopping at ${done} of ${of}`,
      outcome: (o: DeleteCounts): string =>
        [
          o.deleted > 0 || o.kept + o.gone + o.failed + o.unsure === 0
            ? o.deleted === 1
              ? "Deleted 1 chat"
              : `Deleted ${o.deleted} chats`
            : "",
          o.kept > 0
            ? `${o.kept} ${o.kept === 1 ? "has" : "have"} changed since you ticked ${o.kept === 1 ? "it" : "them"} and ${o.kept === 1 ? "was" : "were"} kept`
            : "",
          o.gone > 0 ? `${o.gone} ${o.gone === 1 ? "was" : "were"} deleted already` : "",
          o.failed > 0
            ? `${o.failed} could not be deleted and ${o.failed === 1 ? "is" : "are"} still there`
            : "",
          o.unsure > 0 ? `${o.unsure} unclear: maybe gone or still going` : "",
          o.left > 0 ? `${o.left} left alone` : "",
        ]
          .filter((part) => part !== "")
          .join(". "),
      brokeOff: (said: string, reason: string): string => `${said}. Reason: ${reason}`,
    },
  },

  apiErrors: {
    desktop_shell_only: "Showing a folder is available from the desktop app's own window.",
  },
};

export const S = defineStrings({ zh, en });

/** A name in both languages at once, for the Settings search. */
export const bilingual = (pick: (d: typeof zh) => string) => ({ en: pick(en), zh: pick(zh) });
