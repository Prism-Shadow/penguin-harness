import { apiBase } from "../sdk/workbench.js";

// As in the Images workbench, take the Project segment after the SDK's own API prefix.
// The mount also scopes preferences to this host, including a machine or reverse proxy.
const mount = new URL("../", import.meta.url).pathname;
const projects = apiBase + "/projects/";
const project = mount.startsWith(projects) && mount.slice(projects.length).split("/")[0];

const $ = (id) => document.getElementById(id);
const hostLanguage = window.parent !== window && window.parent.document.documentElement.lang;
const zh = (hostLanguage || navigator.language).toLowerCase().startsWith("zh");
if (zh) {
  document.documentElement.lang = "zh";
  for (const el of document.querySelectorAll("[data-zh]")) el.textContent = el.dataset.zh;
  for (const el of document.querySelectorAll("[data-label]")) {
    el.setAttribute("aria-label", el.dataset.label);
    if (el.placeholder) el.placeholder = el.dataset.label;
  }
}
for (const option of $("move-target").options) {
  $("status-filter").append(option.cloneNode(true));
}
const STATUS_LABELS = Object.fromEntries(
  Array.from($("move-target").options, (option) => [option.value, option.text]),
);
const COLUMNS = Object.keys(STATUS_LABELS);
const STATUS_TONES = {
  proposed: "neutral",
  in_progress: "info",
  review: "attention",
  done: "success",
  rejected: "danger",
};
const VALID_FILTERS = new Set(["all", ...COLUMNS]);

let viewerUserId = null;
let selectedOrgId = null;
let statusFilter = "all";
let tickets = [];
let ticketsOrgId = null;
let activeDetail = null;

let loadAllSeq = 0;
let listController = null;
let detailSeq = 0;
let detailController = null;

const isAbortError = (err) => err?.name === "AbortError";

async function fetchJson(url, options) {
  const res = await fetch(url, { credentials: "same-origin", ...options });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message || data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error?.code || null;
    throw err;
  }
  if (!data) throw new Error(zh ? "服务器未返回数据。" : "No response from the server.");
  return data;
}

const orgApi = (suffix, body, extra) => {
  if (!project) throw new Error(zh ? "无法确定当前项目。" : "Project context unavailable.");
  const url = projects + project + "/organizations" + suffix;
  return fetchJson(url, {
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
    ...extra,
  });
};

function viewPrefKey() {
  if (!viewerUserId) return null;
  return ["penguin.org-tickets.view", mount, viewerUserId].map(encodeURIComponent).join(":");
}

function readViewPrefs() {
  const key = viewPrefKey();
  if (!key) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "null");
    if (!parsed || typeof parsed !== "object") return null;
    return {
      selectedOrgId:
        typeof parsed.selectedOrgId === "string" && parsed.selectedOrgId.trim() !== ""
          ? parsed.selectedOrgId.trim()
          : null,
      statusFilter:
        typeof parsed.statusFilter === "string" && VALID_FILTERS.has(parsed.statusFilter)
          ? parsed.statusFilter
          : "all",
    };
  } catch {
    return null;
  }
}

function persistViewState() {
  const key = viewPrefKey();
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify({ selectedOrgId, statusFilter }));
  } catch {
    // Best-effort browser preference persistence.
  }
}

function showError(id, err) {
  const el = $(id);
  el.textContent = err instanceof Error ? err.message : String(err);
  el.hidden = false;
}

function clearError(id) {
  $(id).hidden = true;
}

function setDetailControlsEnabled(enabled) {
  $("move-target").disabled = !enabled;
  $("move-btn").disabled = !enabled;
  $("reason").disabled = !enabled;
  const form = $("progress-form");
  form.elements.note.disabled = !enabled;
  form.querySelector('button[type="submit"]').disabled = !enabled;
}

function resetDetail({ keepDraft = false } = {}) {
  detailSeq += 1;
  detailController?.abort();
  detailController = null;
  activeDetail = null;
  setDetailControlsEnabled(false);
  clearError("detail-error");
  if (!keepDraft) $("progress-form").reset();
}

function closeDetail() {
  if ($("detail-dialog").open) $("detail-dialog").close();
  else resetDetail();
}

function clearBoard() {
  closeDetail();
  if ($("create-dialog").open) $("create-dialog").close();
  listController?.abort();
  listController = null;
  tickets = [];
  ticketsOrgId = null;
  $("controls").hidden = true;
  $("org-select").hidden = true;
  $("org-select").replaceChildren();
  $("new-ticket").disabled = true;
  $("ticket-list").replaceChildren();
  $("summary").textContent = "";
}

function clearViewerState() {
  clearBoard();
  $("search").value = "";
  $("create-form").reset();
}

function showUnavailable(message) {
  clearBoard();
  $("unavailable-text").textContent = message;
  $("unavailable").hidden = false;
}

function renderTickets() {
  const list = $("ticket-list");
  const query = $("search").value.trim().toLowerCase();
  const visible = tickets.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (!query) return true;
    return (
      item.title.toLowerCase().includes(query) ||
      item.ticketId.toLowerCase().includes(query) ||
      (item.owner || "").toLowerCase().includes(query)
    );
  });

  if (visible.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty wb-muted";
    empty.textContent =
      tickets.length === 0
        ? zh
          ? "该组织还没有工单。"
          : "No tickets in this organization yet."
        : zh
          ? "没有符合筛选条件的工单。"
          : "No tickets match the current filter.";
    list.replaceChildren(empty);
  } else {
    list.replaceChildren(
      ...visible.map((item) => {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.ticketId = item.ticketId;
        btn.dataset.orgId = ticketsOrgId || "";

        const left = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = item.title;
        const meta = document.createElement("div");
        meta.className = "row-meta wb-muted";
        const idSpan = document.createElement("span");
        idSpan.className = "mono";
        idSpan.textContent = item.ticketId;
        const priority = document.createElement("span");
        priority.className = "wb-badge";
        priority.textContent = item.priority;
        meta.append(idSpan, priority);
        if (item.owner) {
          const owner = document.createElement("span");
          owner.textContent = item.owner;
          meta.append(owner);
        }
        left.append(title, meta);

        const badge = document.createElement("span");
        badge.className = "wb-badge";
        badge.dataset.tone = STATUS_TONES[item.status] || "neutral";
        badge.textContent = STATUS_LABELS[item.status] || item.status;

        btn.append(left, badge);
        btn.onclick = () => void openDetail(ticketsOrgId, item.ticketId);
        li.append(btn);
        return li;
      }),
    );
  }

  $("summary").textContent = zh
    ? `显示 ${visible.length} 条，共 ${tickets.length} 条`
    : `Showing ${visible.length} of ${tickets.length}`;
}

async function loadTickets(orgId) {
  listController?.abort();
  const controller = new AbortController();
  listController = controller;
  clearError("page-error");
  try {
    const board = await orgApi(`/${encodeURIComponent(orgId)}/tickets`, undefined, {
      signal: controller.signal,
    });
    if (controller.signal.aborted || orgId !== selectedOrgId) return;
    ticketsOrgId = orgId;
    tickets = COLUMNS.flatMap((col) => board?.columns?.[col] ?? []);
    renderTickets();
  } catch (err) {
    if (isAbortError(err) || controller.signal.aborted || orgId !== selectedOrgId) return;
    throw err;
  } finally {
    if (listController === controller) listController = null;
  }
}

async function loadAll() {
  const seq = ++loadAllSeq;
  clearError("page-error");
  $("unavailable").hidden = true;

  const prevUserId = viewerUserId;
  const me = await fetchJson(`${apiBase}/me`).catch(() => null);
  if (seq !== loadAllSeq) return;
  const nextUserId =
    typeof me?.user?.userId === "string" && me.user.userId.trim() !== ""
      ? me.user.userId.trim()
      : null;

  if (nextUserId === null) {
    if (prevUserId !== null) {
      clearViewerState();
      selectedOrgId = null;
      $("status-filter").value = statusFilter = "all";
    }
    viewerUserId = null;
  } else if (nextUserId !== prevUserId) {
    clearViewerState();
    viewerUserId = nextUserId;
    const saved = readViewPrefs();
    selectedOrgId = saved?.selectedOrgId ?? null;
    statusFilter = saved?.statusFilter ?? "all";
    $("status-filter").value = statusFilter;
  }

  let orgs;
  try {
    const data = await orgApi("");
    if (seq !== loadAllSeq) return;
    orgs = data.organizations;
  } catch (err) {
    if (seq !== loadAllSeq) return;
    if (err.status === 404) {
      showUnavailable(
        err.code === "company_mode_off"
          ? zh
            ? "请联系管理员开启公司模式。"
            : "Organization mode is turned off on this server."
          : zh
            ? "组织插件已停用或不可用。"
            : "Organization plugin is disabled or unavailable on this server.",
      );
      return;
    }
    showError("page-error", err);
    return;
  }

  if (orgs.length === 0) {
    showUnavailable(
      zh ? "请先在当前项目中创建组织。" : "No organizations exist in this Project yet.",
    );
    return;
  }

  const prevOrgId = selectedOrgId;
  if (!orgs.some((o) => o.orgId === selectedOrgId)) {
    selectedOrgId = orgs[0].orgId;
    persistViewState();
  }
  if (prevOrgId !== selectedOrgId) {
    closeDetail();
    tickets = [];
    $("ticket-list").replaceChildren();
    $("summary").textContent = "";
  }

  const select = $("org-select");
  select.replaceChildren(
    ...orgs.map((org) => {
      const opt = document.createElement("option");
      opt.value = org.orgId;
      opt.textContent = org.name || org.orgId;
      return opt;
    }),
  );
  select.value = selectedOrgId;
  select.hidden = false;
  $("controls").hidden = false;
  $("new-ticket").disabled = false;

  try {
    await loadTickets(selectedOrgId);
  } catch (err) {
    showError("page-error", err);
  }
}

async function openDetail(orgId, ticketId, { keepDraft = false } = {}) {
  if (!orgId || orgId !== selectedOrgId) return;
  resetDetail({ keepDraft });
  const seq = detailSeq;
  const controller = new AbortController();
  detailController = controller;
  const dialog = $("detail-dialog");
  $("detail-title").textContent = zh ? "正在加载…" : "Loading...";
  $("detail-status").textContent = "";
  $("detail-priority").textContent = "";
  $("detail-id").textContent = ticketId;
  $("detail-body").textContent = "";
  if (!dialog.open) dialog.showModal();

  try {
    const detail = await orgApi(
      `/${encodeURIComponent(orgId)}/tickets/${encodeURIComponent(ticketId)}`,
      undefined,
      { signal: controller.signal },
    );
    if (seq !== detailSeq || orgId !== selectedOrgId || !dialog.open) return;

    activeDetail = { orgId, ticketId: detail.ticketId };
    $("detail-title").textContent = detail.title;
    $("detail-status").textContent = STATUS_LABELS[detail.status] || detail.status;
    $("detail-status").dataset.tone = STATUS_TONES[detail.status] || "neutral";
    $("detail-priority").textContent = detail.priority;
    $("detail-id").textContent = detail.ticketId;
    const sections = [];
    if (detail.goal?.trim()) sections.push(detail.goal.trim());
    if (detail.progress?.length)
      sections.push((zh ? "进度：\n- " : "Progress:\n- ") + detail.progress.join("\n- "));
    $("detail-body").textContent = sections.join("\n\n") || (zh ? "暂无说明" : "(No details)");
    $("move-target").value = detail.status;
    $("reason").value = "";
    $("reason").hidden = detail.status !== "rejected";
    setDetailControlsEnabled(true);
  } catch (err) {
    if (isAbortError(err) || seq !== detailSeq || orgId !== selectedOrgId || !dialog.open) return;
    activeDetail = null;
    setDetailControlsEnabled(false);
    showError("detail-error", err);
  } finally {
    if (detailController === controller) detailController = null;
  }
}

async function mutateActiveDetail(runMutation, { refreshList = false, keepDraft = false } = {}) {
  const target = activeDetail;
  if (!target || $("move-btn").disabled || target.orgId !== selectedOrgId) return;
  const seq = detailSeq;
  const isCurrent = () =>
    detailSeq === seq &&
    selectedOrgId === target.orgId &&
    $("detail-dialog").open &&
    activeDetail?.orgId === target.orgId &&
    activeDetail?.ticketId === target.ticketId;

  setDetailControlsEnabled(false);
  clearError("detail-error");
  try {
    await runMutation(target);
  } catch (err) {
    if (isCurrent()) {
      showError("detail-error", err);
      setDetailControlsEnabled(true);
    }
    return;
  }

  if (refreshList && selectedOrgId === target.orgId) {
    void loadTickets(target.orgId).catch((err) => {
      if (selectedOrgId === target.orgId) showError("page-error", err);
    });
  }
  if (isCurrent()) await openDetail(target.orgId, target.ticketId, { keepDraft });
}

$("org-select").onchange = () => {
  selectedOrgId = $("org-select").value;
  closeDetail();
  tickets = [];
  ticketsOrgId = selectedOrgId;
  renderTickets();
  persistViewState();
  void loadTickets(selectedOrgId).catch((err) => showError("page-error", err));
};

$("status-filter").onchange = () => {
  statusFilter = $("status-filter").value;
  persistViewState();
  renderTickets();
};

$("search").oninput = renderTickets;
$("refresh").onclick = () => void loadAll();
$("retry-load").onclick = () => void loadAll();
$("new-ticket").onclick = () => {
  clearError("create-error");
  $("create-form").reset();
  $("create-dialog").showModal();
};
$("create-close").onclick = () => $("create-dialog").close();
$("create-cancel").onclick = () => $("create-dialog").close();
$("detail-close").onclick = closeDetail;
$("detail-dialog").addEventListener("close", () => resetDetail());

$("create-form").onsubmit = async (event) => {
  event.preventDefault();
  const targetOrgId = selectedOrgId;
  if (!targetOrgId) return;
  clearError("create-error");
  const form = event.currentTarget;
  const title = form.elements.title.value.trim();
  const priority = form.elements.priority.value;
  const body = form.elements.body.value.trim();
  if (!title) return;
  $("create-submit").disabled = true;
  try {
    const created = await orgApi(`/${encodeURIComponent(targetOrgId)}/tickets`, {
      title,
      priority,
      ...(body ? { goal: body } : {}),
    });
    $("create-dialog").close();
    if (selectedOrgId !== targetOrgId) return;
    $("search").value = "";
    $("status-filter").value = statusFilter = "all";
    persistViewState();
    void loadTickets(targetOrgId).catch((err) => showError("page-error", err));
    await openDetail(targetOrgId, created.ticketId);
  } catch (err) {
    showError("create-error", err);
  } finally {
    $("create-submit").disabled = false;
  }
};

$("move-target").onchange = () => {
  $("reason").hidden = $("move-target").value !== "rejected";
};
$("move-btn").onclick = () => {
  const status = $("move-target").value;
  const reason = status === "rejected" ? $("reason").value.trim() : undefined;
  if (status === "rejected" && !reason) {
    $("reason").focus();
    return;
  }
  void mutateActiveDetail(
    (target) =>
      orgApi(
        `/${encodeURIComponent(target.orgId)}/tickets/${encodeURIComponent(target.ticketId)}/move`,
        reason !== undefined ? { status, reason } : { status },
      ),
    { refreshList: true, keepDraft: true },
  );
};

$("progress-form").onsubmit = (event) => {
  event.preventDefault();
  const text = event.currentTarget.elements.note.value.trim();
  if (!text) return;
  void mutateActiveDetail((target) =>
    orgApi(
      `/${encodeURIComponent(target.orgId)}/tickets/${encodeURIComponent(target.ticketId)}/progress`,
      { text },
    ),
  );
};

setDetailControlsEnabled(false);
void loadAll();
