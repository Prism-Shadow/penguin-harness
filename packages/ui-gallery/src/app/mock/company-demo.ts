/**
 * Company mode in the demo: one organization, `docs-team`, run by the docs Agent with the
 * release-notes Agent and the General Agent under it — the same organization whose scheduler
 * opened the release-notes desk (`s-org-digest`, harness-transcript.ts). A frame asks for it
 * with `company=1`; without it the demo answers every organization route as a server with
 * company mode off does (routes.ts), so the other surfaces never show the mode switch.
 *
 * Reads answer the fixture; a channel message is appended and a channel read, the two things
 * a person does in a channel every day; every other write answers `demo_read_only`.
 */
import type {
  OrganizationDetail,
  OrganizationSummary,
  OrgCalendarItem,
  OrgCalendarResponse,
  OrgChannelDetail,
  OrgChannelItem,
  OrgChannelMember,
  OrgChannelMessage,
  OrgChannelMessagesResponse,
  OrgChartResponse,
  OrgEmployeeItem,
  OrgFinanceResponse,
  OrgHandbookFilesResponse,
  OrgSessionsResponse,
  OrgTicketDetail,
  OrgTicketItem,
  OrgTicketsResponse,
  OrgTicketStatus,
} from "@prismshadow/penguin-library-organization/types";
import { IDS } from "./ids";
import type { Lang } from "./types";

export const DEMO_ORG = "docs-team";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

const CEO = IDS.agents.docs;
const NOTES = IDS.agents.notes;
const QA = IDS.agents.general;
const ME = `user:${IDS.users.admin}`;
const MEMBER = `user:${IDS.users.member}`;

export interface DemoCompany {
  summary: OrganizationSummary;
  detail: OrganizationDetail;
  chart: OrgChartResponse;
  channels: OrgChannelItem[];
  members: Record<string, OrgChannelMember[]>;
  messages: Record<string, OrgChannelMessage[]>;
  tickets: OrgTicketItem[];
  calendar: OrgCalendarResponse;
  finance: OrgFinanceResponse;
  sessions: OrgSessionsResponse;
  handbook: OrgHandbookFilesResponse;
  /** Today in the organization's timezone, `yyyy-mm-dd`. */
  today: string;
  lang: Lang;
}

export function buildCompany(lang: Lang, now: number, userName: string): DemoCompany {
  const L = <T>(zh: T, en: T): T => (lang === "zh" ? zh : en);
  const period = iso(now).slice(0, 7);
  const today = iso(now).slice(0, 10);
  const names = {
    [CEO]: L("文档专家", "Docs Expert"),
    [NOTES]: L("发布说明", "Release Notes"),
    [QA]: L("通用 Agent", "General Agent"),
  } as Record<string, string>;

  const employees: OrgEmployeeItem[] = [
    {
      agentId: CEO,
      name: names[CEO]!,
      title: L("文档负责人", "Head of docs"),
      reportsTo: null,
      duties: L(
        "决定每周的文档重点，审阅发布摘要。",
        "Sets the docs priorities each week and reviews the release digest.",
      ),
      workspace: ".",
      resolvedWorkspace: "/home/demo/projects/docs-team/workspace",
      budget: 10,
      state: "idle",
      spend: { own: 0.62, cumulative: 3.71, ratio: 0.371 },
    },
    {
      agentId: NOTES,
      name: names[NOTES]!,
      title: L("发布编辑", "Release editor"),
      reportsTo: CEO,
      duties: L(
        "每周五汇总合并的 PR，写成双语发布摘要。",
        "Turns the week's merged PRs into a bilingual release digest every Friday.",
      ),
      workspace: "release-notes",
      resolvedWorkspace: "/home/demo/projects/release-notes",
      budget: 4,
      state: "running",
      desk: {
        sessionId: IDS.sessions.orgDesk,
        workspace: "/home/demo/projects/release-notes",
        openedAt: iso(now - 6 * DAY),
      },
      spend: { own: 1.84, cumulative: 1.84, ratio: 0.46 },
    },
    {
      agentId: QA,
      name: names[QA]!,
      title: L("质量审核", "QA reviewer"),
      reportsTo: CEO,
      duties: L("检查每篇文档的链接和代码示例。", "Checks every page's links and code samples."),
      workspace: ".",
      resolvedWorkspace: "/home/demo/projects/docs-team/workspace",
      budget: 1.5,
      state: "paused",
      spend: { own: 1.25, cumulative: 1.25, ratio: 0.833 },
    },
  ];

  const ticket = (
    ticketId: string,
    title: string,
    status: OrgTicketStatus,
    owner: string,
    extra: Partial<OrgTicketItem> = {},
  ): OrgTicketItem => ({
    ticketId,
    title,
    status,
    owner,
    notify: [],
    priority: "P1",
    sessions: [],
    running: false,
    cost: 0,
    ...extra,
  });
  const ym = period.replace("-", "");
  const tickets: OrgTicketItem[] = [
    ticket(
      `${ym}01-hooks-guide`,
      L("补写 Hooks 指南", "Write the hooks guide"),
      "proposed",
      `agent:${CEO}`,
      { priority: "P2" },
    ),
    ticket(`${ym}02-search-index`, L("重建搜索索引", "Rebuild the search index"), "proposed", ME, {
      due: iso(now + 3 * DAY).slice(0, 10),
    }),
    ticket(
      `${ym}03-weekly-digest`,
      L("本周发布摘要", "This week's release digest"),
      "in_progress",
      `agent:${NOTES}`,
      {
        priority: "P0",
        running: true,
        cost: 0.94,
        sessions: [IDS.sessions.orgDesk],
      },
    ),
    ticket(
      `${ym}04-broken-links`,
      L("修复 12 个失效链接", "Fix 12 broken links"),
      "in_progress",
      `agent:${QA}`,
      {
        blocked: L("预算已暂停", "Budget paused"),
        cost: 1.1,
      },
    ),
    ticket(`${ym}05-mcp-page`, L("MCP 配置页改版", "Revise the MCP setup page"), "review", ME, {
      cost: 0.41,
    }),
    ticket(
      `${ym}06-changelog-0212`,
      L("0.21.2 更新日志", "0.21.2 changelog"),
      "done",
      `agent:${NOTES}`,
      { cost: 0.38, priority: "P2" },
    ),
    ticket(`${ym}07-old-faq`, L("合并旧 FAQ", "Merge the old FAQ"), "rejected", `agent:${CEO}`, {
      priority: "P2",
    }),
  ];
  const columns = (status: OrgTicketStatus) => tickets.filter((t) => t.status === status);

  const msg = (
    id: string,
    minutesAgo: number,
    sender: string,
    text: string,
    mentions: string[] = [],
    extra: Partial<OrgChannelMessage> = {},
  ): OrgChannelMessage => ({
    id,
    time: iso(now - minutesAgo * 60_000),
    sender,
    hop: 0,
    text,
    mentions,
    ...extra,
  });
  const allHands: OrgChannelMessage[] = [
    msg("m1", 300, "system", "", [], {
      notice: {
        kind: "employee_joined",
        params: {
          agent: `agent:${QA}`,
          title: L("质量审核", "QA reviewer"),
          reportsTo: `agent:${CEO}`,
        },
      },
    }),
    msg(
      "m2",
      240,
      `agent:${CEO}`,
      L(
        "本周重点：**Hooks 指南**和失效链接。@release-notes 周五前把发布摘要发到这里。",
        "This week: the **hooks guide** and the broken links. @release-notes post the release digest here by Friday.",
      ),
      [`agent:${NOTES}`],
      { hop: 0 },
    ),
    msg(
      "m3",
      180,
      `agent:${NOTES}`,
      L(
        "收到。摘要草稿在 `release-notes/2026-w50.md`，涵盖 14 个 PR。",
        "On it. The draft is in `release-notes/2026-w50.md` and covers 14 PRs.",
      ),
      [],
      { hop: 1, refs: { ticket: `${ym}03-weekly-digest` } },
    ),
    msg("m4", 95, "system", "", [], {
      notice: {
        kind: "budget_paused",
        params: {
          agent: `agent:${QA}`,
          percent: "100",
          period: L("月度", "monthly"),
          cost: "2.00",
          budget: "2.00",
        },
      },
    }),
    msg(
      "m5",
      40,
      ME,
      L(
        "@docs-expert 质量审核的预算先加到 3 美元，链接修复不能等。",
        "@docs-expert raise the QA budget to $3 — the link fixes can't wait.",
      ),
      [`agent:${CEO}`],
    ),
    msg(
      "m6",
      12,
      `agent:${CEO}`,
      L(
        "好的，已调整。@all 周五 17:00 前冻结文档改动。",
        "Done. @all freeze docs changes by 17:00 on Friday.",
      ),
      ["all"],
      { hop: 1 },
    ),
  ];
  const releases: OrgChannelMessage[] = [
    msg(
      "r1",
      600,
      `agent:${NOTES}`,
      L("0.21.2 的更新日志已经发布。", "The 0.21.2 changelog is out."),
      [],
    ),
    msg(
      "r2",
      30,
      MEMBER,
      L(
        "@release-notes 这周能加上迁移说明吗？",
        "@release-notes can this week's add the migration notes?",
      ),
      [`agent:${NOTES}`],
    ),
  ];

  const member = (principal: string): OrgChannelMember => {
    const [kind, id] = principal.split(":") as ["agent" | "user", string];
    return {
      principal,
      kind,
      name: kind === "agent" ? (names[id] ?? id) : id === IDS.users.admin ? userName : id,
    };
  };
  const everyone = [`agent:${CEO}`, `agent:${NOTES}`, `agent:${QA}`, ME, MEMBER];
  const channel = (
    channelId: string,
    name: string,
    purpose: string,
    list: OrgChannelMessage[],
    extra: Partial<OrgChannelItem>,
  ): OrgChannelItem => ({
    channelId,
    name,
    purpose,
    everyone: false,
    archived: false,
    createdBy: ME,
    createdAt: iso(now - 20 * DAY),
    memberCount: 0,
    isMember: true,
    unread: 0,
    mentionsMe: 0,
    lastMessageAt: list.at(-1)?.time ?? null,
    ...extra,
  });
  const channels: OrgChannelItem[] = [
    channel("default_channel", "all-hands", "", allHands, {
      everyone: true,
      memberCount: everyone.length,
      unread: 2,
      mentionsMe: 1,
      createdBy: "system",
    }),
    channel(
      "ch_releases",
      L("发布", "releases"),
      L("每周发布摘要和更新日志", "Weekly digests and changelogs"),
      releases,
      {
        memberCount: 3,
        unread: 1,
      },
    ),
    channel("ch_design", L("设计评审", "design-review"), "", [], {
      memberCount: 2,
      lastMessageAt: null,
    }),
    channel("ch_launch", L("0.20 发布", "launch-0-20"), "", [], {
      archived: true,
      memberCount: 4,
      lastMessageAt: null,
    }),
  ];
  const members: Record<string, OrgChannelMember[]> = {
    default_channel: everyone.map(member),
    ch_releases: [ME, MEMBER, `agent:${NOTES}`].map(member),
    ch_design: [ME, `agent:${CEO}`].map(member),
    ch_launch: [ME, MEMBER, `agent:${CEO}`, `agent:${NOTES}`].map(member),
  };

  const event = (
    agentId: string,
    name: string,
    title: string,
    prompt: string,
    hour: number,
    extra: Partial<OrgCalendarItem> = {},
  ): OrgCalendarItem => {
    const start = new Date(now);
    start.setUTCHours(hour, 0, 0, 0);
    const eventPeriod = extra.period ?? "7d";
    const periodMatch = /^(\d+)([dhm])$/.exec(eventPeriod);
    const periodMs = periodMatch
      ? Number(periodMatch[1]) *
        (periodMatch[2] === "d" ? DAY : periodMatch[2] === "h" ? HOUR : HOUR / 60)
      : 7 * DAY;
    return {
      agentId,
      name,
      title,
      prompt,
      enabled: true,
      startAt: iso(start.getTime() - 14 * DAY),
      period: eventPeriod,
      status: "active",
      nextFireAt: iso(start.getTime() + (start.getTime() < now ? periodMs : 0)),
      paused: false,
      ...extra,
    } as OrgCalendarItem;
  };
  const events: OrgCalendarItem[] = [
    event(
      NOTES,
      "weekly-digest",
      L("每周发布摘要", "Weekly release digest"),
      L("汇总本周合并的 PR。", "Summarize the PRs merged this week."),
      9,
      {
        lastFiredAt: iso(now - 3 * HOUR),
        lastOutcome: "fired",
      },
    ),
    event(
      CEO,
      "standup",
      L("每日站会", "Daily standup"),
      L("在全员频道里列出今日重点。", "Post today's priorities in all-hands."),
      1,
      {
        period: "1d",
        lastOutcome: "fired",
        lastFiredAt: iso(now - 8 * HOUR),
      },
    ),
    event(
      QA,
      "link-sweep",
      L("链接巡检", "Link sweep"),
      L("检查所有文档的失效链接。", "Check every page for broken links."),
      14,
      {
        paused: true,
        lastOutcome: "paused",
      },
    ),
  ];

  const daily = Array.from({ length: Number(today.slice(8, 10)) }, (_, i) => ({
    date: `${period}-${String(i + 1).padStart(2, "0")}`,
    cost: Math.round((0.08 + ((i * 7) % 5) * 0.05) * 100) / 100,
  }));
  const total = 3.71;

  const summary: OrganizationSummary = {
    projectId: IDS.project,
    orgId: DEMO_ORG,
    name: L("文档团队", "Docs team"),
    mission: L(
      "让 PenguinHarness 的文档始终准确、可读、双语同步。",
      "Keep PenguinHarness's docs accurate, readable and in step in both languages.",
    ),
    status: "active",
    employeeCount: employees.length,
    runningCount: 1,
    pausedCount: 1,
    openTickets:
      columns("proposed").length + columns("in_progress").length + columns("review").length,
    blockedTickets: 1,
    createdBy: IDS.users.admin,
    spend: { period, cost: total, budget: 10, ratio: total / 10 },
  };
  const detail: OrganizationDetail = {
    ...summary,
    settings: {
      name: summary.name,
      mission: summary.mission,
      status: "active",
      timezone: "Asia/Shanghai",
      approvalMode: "allow-all",
      mentionChainLimit: 4,
      budgetWarnRatio: 0.8,
      budgetPauseRatio: 1,
      createdBy: IDS.users.admin,
      language: lang,
    },
    board: {
      proposed: columns("proposed").length,
      in_progress: columns("in_progress").length,
      review: columns("review").length,
      done: columns("done").length,
      rejected: columns("rejected").length,
    },
    today: events.slice(0, 2),
    pending: {
      mentions: 1,
      reviewTickets: columns("review"),
      blockedByMe: [],
    },
    recentMessages: allHands.slice(-4),
    alerts: [
      { agentId: QA, period, warnedAt: iso(now - 5 * HOUR), pausedAt: iso(now - 95 * 60_000) },
    ],
    inbox: {
      mentions: [allHands[4]!, allHands[5]!].filter((m) => m.mentions.length > 0).slice(-1),
      blockedTickets: tickets.filter((t) => t.blocked),
      doneTickets: columns("done").map((t) => ({ ...t, closedAt: iso(now - DAY) })),
    },
    ceoDeskSessionId: IDS.sessions.orgDesk,
  };

  // The server's defaults for `budget_warn_ratio` and `budget_pause_ratio`.
  const budgetRatios = { budgetWarnRatio: 0.8, budgetPauseRatio: 1 };

  return {
    lang,
    today,
    summary,
    detail,
    chart: { ceoAgentId: CEO, employees, ...budgetRatios },
    channels,
    members,
    messages: { default_channel: allHands, ch_releases: releases, ch_design: [], ch_launch: [] },
    tickets,
    calendar: { events, invalidFiles: [] },
    finance: {
      period,
      currency: "USD",
      ...budgetRatios,
      employees: employees.map((e) => ({
        agentId: e.agentId,
        name: e.name,
        title: e.title,
        reportsTo: e.reportsTo,
        own: e.spend.own,
        cumulative: e.spend.cumulative,
        ...(e.budget !== undefined ? { budget: e.budget } : {}),
        ...(e.spend.ratio !== undefined ? { ratio: e.spend.ratio } : {}),
        warned: e.agentId === QA,
        paused: e.agentId === QA,
      })),
      tickets: tickets
        .filter((t) => t.cost > 0)
        .map((t) => ({
          ticketId: t.ticketId,
          title: t.title,
          status: t.status,
          cost: t.cost,
          rolledUp: t.cost,
        })),
      daily,
      alerts: detail.alerts,
      total,
      unpriced: false,
    },
    sessions: {
      desks: [
        {
          agentId: NOTES,
          name: names[NOTES]!,
          sessionId: IDS.sessions.orgDesk,
          title: L("本周发布摘要", "This week's release digest"),
          status: "idle",
          workspace: "/home/demo/projects/release-notes",
          lastActiveAt: iso(now - 3 * HOUR),
        },
      ],
      tickets: [],
    },
    handbook: {
      dir: "/home/demo/.penguin/data/projects/demo/organizations/docs-team/handbook",
      files: [
        { path: "README.md", size: 1840, updatedAt: iso(now - 2 * DAY) },
        { path: "style/voice.md", size: 3120, updatedAt: iso(now - 9 * DAY) },
        { path: "process/release.md", size: 2210, updatedAt: iso(now - 4 * DAY) },
      ],
    },
  };
}

/** The board as the tickets route answers it. */
export function ticketBoard(company: DemoCompany): OrgTicketsResponse {
  const columns = {} as Record<OrgTicketStatus, OrgTicketItem[]>;
  for (const status of ["proposed", "in_progress", "review", "done", "rejected"] as const)
    columns[status] = company.tickets.filter((t) => t.status === status);
  return { columns, invalidFiles: [] };
}

/** One ticket's page. */
export function ticketDetail(company: DemoCompany, ticketId: string): OrgTicketDetail | null {
  const item = company.tickets.find((t) => t.ticketId === ticketId);
  if (!item) return null;
  const zh = company.lang === "zh";
  const created = company.detail.recentMessages[0]?.time ?? new Date().toISOString();
  return {
    ...item,
    goal: zh
      ? "读者打开文档时，每个链接都能用、每段代码都能运行。"
      : "Every link a reader clicks works and every code sample runs.",
    acceptanceCriteria: zh
      ? "- 链接检查零失败\n- 代码示例全部通过 CI"
      : "- The link check reports no failures\n- Every code sample passes CI",
    progress:
      item.status === "proposed"
        ? []
        : [zh ? "已列出所有受影响的页面。" : "Listed every affected page."],
    result: item.status === "done" ? (zh ? "已发布。" : "Published.") : "",
    history: [
      { at: created, by: `user:${IDS.users.admin}`, action: "created" },
      ...(item.status !== "proposed"
        ? [{ at: created, by: item.owner, action: "moved" as const, note: item.status }]
        : []),
    ],
    body: `# ${item.title}\n`,
    children: [],
    rolledUpCost: item.cost,
    sessionItems: item.sessions.map((sessionId) => ({
      sessionId,
      agentId: IDS.agents.notes,
      title: item.title,
      status: "idle",
    })),
  };
}

/** One channel with its members. */
export function channelDetail(company: DemoCompany, channelId: string): OrgChannelDetail | null {
  const item = company.channels.find((c) => c.channelId === channelId);
  if (!item) return null;
  return { ...item, members: company.members[channelId] ?? [] };
}

/** One channel's day of messages: the demo keeps every message on today's page. */
export function channelMessages(
  company: DemoCompany,
  channelId: string,
): OrgChannelMessagesResponse {
  const item = company.channels.find((c) => c.channelId === channelId);
  return {
    channelId,
    date: company.today,
    days: [company.today],
    messages: company.messages[channelId] ?? [],
    unread: item?.unread ?? 0,
    mentionsMe: item?.mentionsMe ?? 0,
  };
}
