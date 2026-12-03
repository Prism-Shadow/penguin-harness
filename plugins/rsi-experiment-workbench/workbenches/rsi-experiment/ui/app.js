const embedded = /\/workbenches\/[^/]+\/ui\//.test(location.pathname);
const API_BASE = embedded ? "../api/workbench" : "./api/main/workbench";

const environment = document.getElementById("environment");
const workbench = document.getElementById("workbench");
const headerMeta = document.getElementById("header-meta");
const notice = document.getElementById("notice");
const drawer = document.getElementById("case-drawer");

const l3Dialog = document.getElementById("l3-dialog");
const l3Form = document.getElementById("l3-form");
const sourceDialog = document.getElementById("source-dialog");
const sourceForm = document.getElementById("source-form");
const benchDialog = document.getElementById("benchmark-dialog");
const benchForm = document.getElementById("benchmark-form");
const expDialog = document.getElementById("exp-dialog");
const expForm = document.getElementById("exp-form");
const overrideDialog = document.getElementById("override-dialog");
const overrideForm = document.getElementById("override-form");
const jsonInput = document.getElementById("import-json");
const folderInput = document.getElementById("import-folder");

const field = (id) => document.getElementById(id);
const escape = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[ch],
  );
const pretty = (v) => JSON.stringify(v, null, 2);
const scorePct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(1).replace(/\.0$/, "")}%` : "—");
const badge = (text, type = "") => `<span class="badge ${type}">${escape(text)}</span>`;
const button = (text, action, opts = {}) =>
  `<button type="button" class="button ${opts.style ?? ""}" data-action="${action}"${opts.disabled ? " disabled" : ""}>${escape(text)}</button>`;
const spec = (name, value) => `<div><dt>${escape(name)}</dt><dd>${value}</dd></div>`;
const code = (v) => `<code>${escape(v)}</code>`;
const option = (v, label, sel = false) =>
  `<option value="${escape(v)}"${sel ? " selected" : ""}>${escape(label)}</option>`;

const STAGES = [
  {
    key: "diagnose_eval",
    num: 1,
    title: "基准评测",
    desc: "在诊断集（前 50%）执行当前版本 Skill 并评分。",
  },
  {
    key: "diagnose",
    num: 2,
    title: "缺陷诊断",
    desc: "结合失分 Trace 与证据定位共性 Skill 缺陷。",
  },
  { key: "propose", num: 3, title: "生成与复测", desc: "改写候选 Skill 并在诊断集复测对比。" },
  {
    key: "holdout_eval",
    num: 4,
    title: "盲测与门禁",
    desc: "保留集盲测并签发 Ed25519 VerificationProof。",
  },
];

let state = null;
let signature = "";
let selectedStageIdx = 0;
let activeEventSource = null;
let subscribedRunId = null;
let sseEvents = [];
let toastTimer = null;
let pollTimer = null;
let actionPending = false;

function announce(msg) {
  notice.textContent = msg;
  notice.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    notice.hidden = true;
  }, 6000);
}

async function api(route, opts = {}) {
  const res = await fetch(API_BASE + route, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: opts.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return null;
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error?.message || `HTTP ${res.status}`);
  }
  return payload;
}

function activeRound(exp) {
  if (!exp || !Array.isArray(exp.rounds)) return null;
  return (
    exp.rounds.find((r) => r.round === exp.current_round) ??
    exp.rounds[exp.rounds.length - 1] ??
    null
  );
}

function syncSseSubscription() {
  const run = state?.active_experiment?.active_run;
  const runId = run && (run.status === "queued" || run.status === "running") ? run.run_id : null;
  if (!runId) {
    if (activeEventSource) {
      activeEventSource.close();
      activeEventSource = null;
      subscribedRunId = null;
    }
    return;
  }
  if (subscribedRunId === runId && activeEventSource) return;
  if (activeEventSource) activeEventSource.close();
  subscribedRunId = runId;
  sseEvents = [];
  const es = new EventSource(`${API_BASE}/runs/${encodeURIComponent(runId)}/events`);
  activeEventSource = es;
  const handleEvent = (ev) => {
    let data = ev.data;
    try {
      data = JSON.parse(ev.data);
    } catch {
      // keep raw
    }
    sseEvents.push({ type: ev.type, data, at: new Date().toLocaleTimeString() });
    if (sseEvents.length > 80) sseEvents.shift();
    const logEl = document.getElementById("sse-log");
    if (logEl) logEl.innerHTML = renderSseLines();
    if (ev.type === "run.completed" || ev.type === "run.failed") {
      es.close();
      activeEventSource = null;
      subscribedRunId = null;
      void refresh();
    }
  };
  for (const name of [
    "run.started",
    "stage.started",
    "case.completed",
    "stage.completed",
    "run.completed",
    "run.failed",
    "message",
  ]) {
    es.addEventListener(name, handleEvent);
  }
  es.onerror = () => {
    // Reconciled on next poll.
  };
}

function renderSseLines() {
  if (!sseEvents.length) return "等待 L3 SSE 事件流…";
  return sseEvents
    .map(
      (ev) =>
        `[${escape(ev.at)}] ${escape(ev.type)} ${escape(typeof ev.data === "string" ? ev.data : JSON.stringify(ev.data))}`,
    )
    .join("\n");
}

function renderHeader() {
  if (!state?.configured) {
    headerMeta.innerHTML = badge("L3 未连接", "warn");
    return;
  }
  const sess = state.session;
  const conn = state.connection;
  if (!sess) {
    headerMeta.innerHTML = `${badge(conn?.l3_url || "L3", "bad")} ${badge(conn?.error || "连接失败", "bad")}`;
    return;
  }
  headerMeta.innerHTML = [
    badge(`L3: ${conn.l3_url}`, "ok"),
    badge(`Project: ${sess.project_id}`, "info"),
    sess.agent_id ? badge(`Agent: ${sess.agent_id}`) : badge("Project 级控制台"),
  ].join("");
}

function renderEnvironment() {
  const conn = state.connection ?? {};
  const sess = state.session;
  const sources = state.sources ?? [];
  const selectedSourceId = state.selection?.selected_source_id;
  const activeSource = sources.find((s) => s.source_id === selectedSourceId) ?? sources[0] ?? null;
  const health = state.active_source_health;

  const l3Card = `
    <section class="panel stack">
      <div class="panel-top">
        <div><p class="eyebrow">L3 平台</p><h2>RSI Server</h2></div>
        ${badge(sess ? "已连接" : state.configured ? "异常" : "待配置", sess ? "ok" : state.configured ? "bad" : "warn")}
      </div>
      ${
        conn.l3_url
          ? `<dl class="specs">
        ${spec("服务地址", code(conn.l3_url))}
        ${sess ? spec("Scope", code((sess.scopes || []).join(", "))) : ""}
        ${sess?.proof_keys?.length ? spec("Ed25519 公钥", code(sess.proof_keys.map((k) => k.key_id).join(", "))) : ""}
      </dl>`
          : `<p class="muted">先配置 L3 <code>rsi-server</code> 地址与作用域 <code>console_token</code>。</p>`
      }
      ${conn.error ? `<p class="callout error">${escape(conn.error)}</p>` : ""}
      <div class="actions">
        ${button(state.configured ? "更改连接" : "配置 L3 连接", "open-l3", { style: "primary" })}
        ${state.configured ? button("断开", "remove-l3", { style: "quiet" }) : ""}
      </div>
    </section>`;

  const sourcePickerHtml = sources.length
    ? `<label class="label">当前 Source<select id="source-select">
        ${sources.map((s) => option(s.source_id, `${s.source_id} (${s.harness_type} · ${s.connection_modes.join("+")})`, s.source_id === activeSource?.source_id)).join("")}
      </select></label>`
    : `<p class="muted">L3 暂无注册 Source。</p>`;

  const healthBadge = !health
    ? ""
    : health.ok
      ? badge(health.mode === "push" ? "Push-Only 就绪" : "Adapter 在线", "ok")
      : badge(health.error?.code || "不可用", "bad");

  const activeSkills = health?.active_skills ?? [];
  const sourceCard = sess
    ? `
    <section class="panel stack">
      <div class="panel-top">
        <div><p class="eyebrow">来源 (L2 / Push)</p><h2>执行来源</h2></div>
        ${healthBadge}
      </div>
      ${sourcePickerHtml}
      ${
        activeSource
          ? `<dl class="specs">
        ${spec("访问级别", code(activeSource.access_level))}
        ${spec("模式", code((activeSource.connection_modes || []).join(", ")))}
        ${activeSource.endpoint_url ? spec("Adapter URL", code(activeSource.endpoint_url)) : ""}
        ${activeSkills.length ? spec("已安装 Skills", activeSkills.map((s) => `<code>${escape(s.name)}</code>`).join(" · ")) : ""}
      </dl>`
          : ""
      }
      ${health && !health.ok && health.error ? `<p class="callout error">${escape(health.error.message)}</p>` : ""}
      <div class="actions">
        ${button("注册 Source", "new-source", { style: "primary" })}
        ${activeSource ? button("编辑", "edit-source", { style: "quiet" }) : ""}
        ${activeSource ? button("健康检查", "check-health", { style: "quiet" }) : ""}
        ${activeSource ? button("删除", "delete-source", { style: "danger" }) : ""}
      </div>
    </section>`
    : "";

  const benchmarks = state.benchmarks ?? [];
  const benchCard = sess
    ? `
    <section class="panel stack">
      <div class="panel-top">
        <div><p class="eyebrow">题库</p><h2>Benchmarks (${benchmarks.length})</h2></div>
        ${button("导入题库", "open-benchmark", { style: "quiet" })}
      </div>
      ${
        benchmarks.length
          ? `<ul class="case-list">${benchmarks.map((b) => `<li><span><code>${escape(b.benchmark_id)}</code></span><small>${b.case_ids.length} 题</small></li>`).join("")}</ul>`
          : `<p class="muted">尚未导入 Benchmark。</p>`
      }
    </section>`
    : "";

  environment.innerHTML = l3Card + sourceCard + benchCard;
}

function renderUnconfigured() {
  workbench.innerHTML = `
    <section class="panel stack">
      <div>
        <p class="eyebrow">RSI API · /console/v1</p>
        <h1>RSI 实验工作台</h1>
      </div>
      <p class="muted">
        本工作台通过作用域 <code>console</code> 令牌连接独立的 L3 <code>rsi-server</code>（默认 <code>http://127.0.0.1:7373</code>），
        支持题库冻结、四阶段进化编排（基准评测 → 缺陷诊断 → 候选生成 → 盲测门禁）、SSE 实时流、Ed25519 证明校验与 Skill 写回/回滚。
      </p>
      <div class="actions">
        ${button("配置 L3 连接", "open-l3", { style: "primary" })}
      </div>
    </section>`;
}

function stageStatusOf(round, key) {
  return round?.stages?.[key]?.status ?? "pending";
}

function renderStageContent(exp, round) {
  const stage = STAGES[selectedStageIdx] ?? STAGES[0];
  const stageKey = stage.key;
  const st = stageStatusOf(round, stageKey);
  const avail = state.session?.features?.experiment_stages ?? {};
  const canRunStage = Boolean(avail[stageKey]) && !exp.active_run;

  const activeRun = exp.active_run;
  const runBanner = activeRun
    ? `<div class="callout stack">
        <div class="toolbar">
          <span><strong>运行中</strong> · ${escape(activeRun.stage)} (${escape(activeRun.run_id)})</span>
          ${badge(activeRun.status, "info busy")}
        </div>
        <div id="sse-log" class="event-log">${renderSseLines()}</div>
      </div>`
    : "";

  const driverNotice =
    avail[stageKey] === false
      ? `<p class="callout warn">当前 L3 服务端未注入 <code>${escape(stageKey)}</code> 实验驱动（将返回 501 unsupported_capability）。可在启动 <code>penguin-rsi-server</code> 时传入 <code>--experiment-drivers</code> 或配置 <code>RSI_EXPERIMENT_MODEL_*</code>。</p>`
      : "";

  let detailHtml = "";
  if (stageKey === "diagnose_eval") {
    detailHtml = `
      <div class="metrics">
        <div class="metric"><p class="muted">基准均分</p><strong>${scorePct(round?.baseline_score)}</strong></div>
        <div class="metric"><p class="muted">Split 状态</p><strong>${exp.split_locked ? "已锁定" : "可调整"}</strong></div>
      </div>
      ${renderCaseComparisons(exp, round, "diagnostic")}`;
  } else if (stageKey === "diagnose") {
    const clusters = round?.clusters ?? [];
    detailHtml = `
      ${round?.diagnosis_summary ? `<p class="callout">${escape(round.diagnosis_summary)}</p>` : ""}
      ${
        clusters.length
          ? clusters
              .map(
                (c) => `
          <article class="cluster">
            <div class="panel-top"><h3>${escape(c.label)}</h3>${badge(c.severity, c.severity === "high" ? "bad" : c.severity === "medium" ? "warn" : "info")}</div>
            <p class="muted">${escape(c.evidence_summary)}</p>
            <p><code>${escape((c.case_ids || []).join(" · "))}</code></p>
          </article>`,
              )
              .join("")
          : `<p class="muted">尚无诊断缺陷簇记录。</p>`
      }`;
  } else if (stageKey === "propose") {
    const diff = round?.candidate_diff;
    detailHtml = `
      ${round?.propose_rationale ? `<p class="callout">${escape(round.propose_rationale)}</p>` : ""}
      ${
        round?.candidate_hash
          ? `<dl class="specs">
        ${spec("候选 Hash", code(round.candidate_hash))}
        ${diff ? spec("变更文件", code(`+${diff.added?.length ?? 0} ~${diff.modified?.length ?? 0} -${diff.removed?.length ?? 0}`)) : ""}
      </dl>`
          : `<p class="muted">尚未生成候选 Skill。</p>`
      }`;
  } else if (stageKey === "holdout_eval") {
    const gate = round?.gate_status ?? "pending";
    const gateBadgeType =
      gate === "approved" || gate === "overridden" ? "ok" : gate === "rejected" ? "bad" : "";
    const isPushOnly =
      Array.isArray(exp.connection_modes) && !exp.connection_modes.includes("pull");
    const deployed = round?.deployed;
    const regressions = round?.regressions ?? [];
    detailHtml = `
      <div class="metrics">
        <div class="metric"><p class="muted">基准均分</p><strong>${scorePct(round?.baseline_score)}</strong></div>
        <div class="metric"><p class="muted">候选均分</p><strong>${scorePct(round?.candidate_score)}</strong></div>
        <div class="metric"><p class="muted">Delta</p><strong>${round?.delta ? scorePct(round.delta.score) : "—"}</strong></div>
        <div class="metric"><p class="muted">门禁结论</p><strong>${badge(gate, gateBadgeType)}</strong></div>
      </div>
      ${(round?.gate_reasons || []).length ? `<p class="callout">${escape(round.gate_reasons.join("；"))}</p>` : ""}
      ${(round?.comparability_warnings || []).length ? `<p class="callout warn">${escape(round.comparability_warnings.join("；"))}</p>` : ""}
      ${regressions.length ? `<div class="callout error">退步用例：${regressions.map((r) => `<code>${escape(r.case_id)}</code> (${scorePct(r.baseline_score)} → ${scorePct(r.candidate_score)})`).join("、")}</div>` : ""}
      ${
        round?.proof_sha256
          ? `<dl class="specs">
        ${spec("VerificationProof SHA-256", code(round.proof_sha256))}
        ${spec("签名公钥 ID", code(round.proof_key_id || "unsigned"))}
      </dl>`
          : ""
      }
      ${deployed ? `<div class="callout">已写回 · Request: <code>${escape(deployed.request_id)}</code>${deployed.backup_id ? ` · Backup: <code>${escape(deployed.backup_id)}</code>` : ""}</div>` : ""}
      <div class="actions">
        ${round?.candidate_hash && !isPushOnly && gate === "approved" && !deployed ? button("写回候选 Skill", "deploy-round", { style: "primary" }) : ""}
        ${round?.candidate_hash && !isPushOnly && gate === "rejected" && !deployed ? button("强制覆盖写回…", "open-override", { style: "danger" }) : ""}
        ${round?.proof_sha256 ? button("导出 Proof Bundle", "export-proof-bundle", { style: "quiet" }) : ""}
        ${deployed?.backup_id && !isPushOnly ? button("回滚本轮写回", "rollback-skill", { style: "danger" }) : ""}
        ${round?.status === "completed" || deployed ? button("开启下一轮", "next-round", { style: "quiet" }) : ""}
      </div>
      ${renderCaseComparisons(exp, round, "holdout")}`;
  }

  return `
    <section class="panel stack">
      <div class="toolbar">
        <div>
          <h2>${stage.num}. ${escape(stage.title)}</h2>
          <p class="muted">${escape(stage.desc)}</p>
        </div>
        <div class="actions">
          ${badge(st, st === "completed" ? "ok" : st === "failed" ? "bad" : st === "running" ? "info busy" : "")}
          ${button(`运行${stage.title}`, "run-stage", { style: "primary", disabled: !canRunStage })}
        </div>
      </div>
      ${driverNotice}
      ${runBanner}
      ${detailHtml}
    </section>`;
}

function renderCaseComparisons(exp, round, splitFilter) {
  const splitIds = new Set(exp.split?.[splitFilter] ?? []);
  const rows = (round?.case_comparisons ?? []).filter(
    (c) => !splitFilter || splitIds.has(c.case_id) || !exp.split,
  );
  if (!rows.length) {
    const bench = state.active_benchmark;
    const cases = (bench?.cases ?? []).filter((c) => splitIds.has(c.case_id));
    if (!cases.length) return "";
    return `<div class="score-list">${cases
      .map(
        (c) => `
      <div class="score-row">
        <button type="button" class="button link" data-case="${escape(c.case_id)}">${escape(c.title || c.case_id)}</button>
        <span class="muted">${escape(c.case_id)}</span>
        ${badge("待运行")}
      </div>`,
      )
      .join("")}</div>`;
  }
  return table(
    ["用例", "基准分", "候选分", "Delta"],
    rows.map(
      (r) => `<tr>
      <td><button type="button" class="button link" data-case="${escape(r.case_id)}">${escape(r.case_id)}</button></td>
      <td class="number">${scorePct(r.baseline_score)}</td>
      <td class="number">${scorePct(r.candidate_score)}</td>
      <td class="number ${r.delta > 0 ? "positive" : r.delta < 0 ? "negative" : ""}">${scorePct(r.delta)}</td>
    </tr>`,
    ),
  );
}

function table(head, rows) {
  return `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${escape(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

function renderSplitPanel(exp) {
  const bench = state.active_benchmark;
  const split = exp.split;
  if (!split) return "";
  const caseMap = new Map((bench?.cases ?? []).map((c) => [c.case_id, c]));
  const editable = !exp.split_locked && !exp.active_run;

  const listHtml = (ids, label) => `
    <div class="dataset-box">
      <h3>${escape(label)} · ${ids.length} 题</h3>
      <ul class="case-list">${ids
        .map((id) => {
          const c = caseMap.get(id);
          return `<li><button type="button" class="button link" data-case="${escape(id)}">${escape(c?.title || id)}</button><small>${escape(c?.stratum || id)}</small></li>`;
        })
        .join("")}</ul>
    </div>`;

  return `
    <details class="panel stack" id="split-panel"${document.getElementById("split-panel")?.open ? " open" : ""}>
      <summary>题库分组 (${split.diagnostic.length} 基准 / ${split.holdout.length} 盲测) ${exp.split_locked ? "· 已锁定" : ""}</summary>
      <div class="dataset-grid">
        ${listHtml(split.diagnostic, "诊断集 (前 50%)")}
        ${listHtml(split.holdout, "保留盲测集 (后 50%)")}
      </div>
      ${
        editable && split.diagnostic.length && split.holdout.length
          ? `
        <div class="swap-controls">
          <label class="label">从诊断集移出<select id="swap-from">${split.diagnostic.map((id) => option(id, caseMap.get(id)?.title || id)).join("")}</select></label>
          <label class="label">从盲测集换入<select id="swap-to">${split.holdout.map((id) => option(id, caseMap.get(id)?.title || id)).join("")}</select></label>
          ${button("交换分组", "swap-split", { style: "quiet" })}
        </div>`
          : ""
      }
    </details>`;
}

function renderWorkbench() {
  if (!state?.configured || !state.session) {
    renderUnconfigured();
    return;
  }
  const exps = state.experiments ?? [];
  const exp = state.active_experiment;
  const round = activeRound(exp);
  const avail = state.session?.features?.experiment_stages ?? {};

  if (!exp) {
    workbench.innerHTML = `
      <section class="panel stack">
        <div class="toolbar">
          <div>
            <p class="eyebrow">L3 Console · ${escape(state.session.project_id)}</p>
            <h1>RSI 实验工作台</h1>
          </div>
          ${button("新建实验", "open-exp", { style: "primary", disabled: !state.sources.length || !state.benchmarks.length })}
        </div>
        <p class="muted">
          ${!state.sources.length ? "请先在左侧注册一个 L3 Source。" : !state.benchmarks.length ? "请先在左侧导入一个 Benchmark 题库。" : "已有可用 Source 与 Benchmark，点击「新建实验」开始四阶段闭环。"}
        </p>
      </section>`;
    return;
  }

  const flowHtml = `<nav class="flow" aria-label="四阶段流程">${STAGES.map((st, idx) => {
    const status = stageStatusOf(round, st.key);
    const active = idx === selectedStageIdx;
    const complete = status === "completed";
    return `<button type="button" class="step${active ? " active" : ""}${complete ? " complete" : ""}" data-stage-idx="${idx}" ${active ? 'aria-current="step"' : ""}>
      <span class="step-number">${complete ? "✓" : st.num}</span>
      <span><strong>${escape(st.title)}</strong><small>${escape(status)}</small></span>
    </button>`;
  }).join("")}</nav>`;

  const expSelector = `
    <div class="experiment-fields">
      <label class="label">当前实验<select id="exp-select">
        ${exps.map((e) => option(e.exp_id, `${e.exp_id} · ${e.skill_name} (${e.benchmark_id})`, e.exp_id === exp.exp_id)).join("")}
      </select></label>
      <label class="label">Source<input type="text" readonly value="${escape(exp.source_id)}"></label>
      <label class="label">评测环境<input type="text" readonly value="${escape(exp.eval_environment)}"></label>
      <label class="label">门禁策略<input type="text" readonly value="${escape(exp.gate_policy)}"></label>
    </div>`;

  workbench.innerHTML = `
    <section class="panel stack">
      <div class="toolbar">
        <div>
          <p class="eyebrow">Round ${exp.current_round} · ${escape(exp.status)}</p>
          <h1>${escape(exp.skill_name)}</h1>
        </div>
        <div class="actions">
          ${button("自动执行全轮 (auto)", "run-auto", { style: "quiet", disabled: !avail.auto || Boolean(exp.active_run) })}
          ${button("新建实验", "open-exp", { style: "primary" })}
        </div>
      </div>
      ${expSelector}
      ${flowHtml}
    </section>
    ${renderStageContent(exp, round)}
    ${renderSplitPanel(exp)}`;
}

function render() {
  if (!state) return;
  renderHeader();
  renderEnvironment();
  renderWorkbench();
  syncSseSubscription();
}

async function refresh() {
  try {
    const next = await api("/state");
    const nextSig = JSON.stringify(next);
    if (nextSig !== signature) {
      signature = nextSig;
      state = next;
      render();
    }
  } catch (err) {
    workbench.innerHTML = `<div class="panel callout error" role="alert">${escape(err.message)}</div>`;
  }
}

async function runAction(fn) {
  if (actionPending) return;
  actionPending = true;
  try {
    await fn();
    signature = "";
    await refresh();
  } catch (err) {
    announce(err.message);
  } finally {
    actionPending = false;
  }
}

function openL3Dialog() {
  field("l3-url").value = state?.connection?.l3_url || "http://127.0.0.1:7373";
  field("l3-token").value = "";
  field("l3-error").hidden = true;
  field("l3-status").textContent = "";
  l3Dialog.showModal();
}

l3Form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  field("l3-error").hidden = true;
  field("l3-status").textContent = "正在验证 L3 会话…";
  field("l3-fields").disabled = true;
  try {
    await api("/connection/save", {
      body: {
        l3_url: field("l3-url").value.trim(),
        console_token: field("l3-token").value.trim(),
      },
    });
    l3Dialog.close();
    announce("L3 RSI Server 已连接");
    signature = "";
    await refresh();
  } catch (err) {
    field("l3-error").textContent = err.message;
    field("l3-error").hidden = false;
  } finally {
    field("l3-status").textContent = "";
    field("l3-fields").disabled = false;
  }
});

function openSourceDialog(existing = null) {
  field("source-title").textContent = existing
    ? `编辑 Source · ${existing.source_id}`
    : "注册 L3 Source";
  field("src-id").value = existing?.source_id || "";
  field("src-id").readOnly = Boolean(existing);
  field("src-harness").value = existing?.harness_type || "codex";
  field("src-access").value = existing?.access_level || "gray_box";
  field("src-agent-id").value = existing?.agent_id || "";
  const modes = existing?.connection_modes || ["push", "pull"];
  field("src-mode-push").checked = modes.includes("push");
  field("src-mode-pull").checked = modes.includes("pull");
  field("src-endpoint").value = existing?.endpoint_url || "http://127.0.0.1:7374";
  field("src-control-token").value = "";
  field("source-error").hidden = true;
  syncSourcePullFields();
  sourceDialog.showModal();
}

function syncSourcePullFields() {
  const pull = field("src-mode-pull").checked;
  field("src-endpoint-wrap").hidden = !pull;
  field("src-token-wrap").hidden = !pull;
}
field("src-mode-pull").addEventListener("change", syncSourcePullFields);

sourceForm.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const id = field("src-id").value.trim();
  const modes = [];
  if (field("src-mode-push").checked) modes.push("push");
  if (field("src-mode-pull").checked) modes.push("pull");
  if (!modes.length) {
    field("source-error").textContent = "请至少选择一种连接模式（push 或 pull）。";
    field("source-error").hidden = false;
    return;
  }
  const body = {
    harness_type: field("src-harness").value,
    access_level: field("src-access").value,
    connection_modes: modes,
    ...(field("src-agent-id").value.trim() ? { agent_id: field("src-agent-id").value.trim() } : {}),
    ...(modes.includes("pull") && field("src-endpoint").value.trim()
      ? { endpoint_url: field("src-endpoint").value.trim() }
      : {}),
    ...(modes.includes("pull") && field("src-control-token").value.trim()
      ? { control_token: field("src-control-token").value.trim() }
      : {}),
  };
  field("source-error").hidden = true;
  field("source-fields").disabled = true;
  try {
    await api(`/sources/${encodeURIComponent(id)}`, { method: "PUT", body });
    await api("/selection", { body: { selected_source_id: id } });
    sourceDialog.close();
    announce(`Source ${id} 已保存`);
    signature = "";
    await refresh();
  } catch (err) {
    field("source-error").textContent = err.message;
    field("source-error").hidden = false;
  } finally {
    field("source-fields").disabled = false;
  }
});

let stagedBenchPayload = null;
function openBenchmarkDialog() {
  stagedBenchPayload = null;
  jsonInput.value = "";
  folderInput.value = "";
  field("bench-id").value = "";
  field("bench-file-name").textContent =
    "支持包含 case.json / prompt.md / workspace 的文件夹，或官方 / PR48 JSON。";
  field("bench-submit").disabled = true;
  field("bench-error").hidden = true;
  benchDialog.showModal();
}

async function folderToPr48Payload(files) {
  const folderName = files[0].webkitRelativePath.split("/")[0];
  const entries = new Map(
    files.map((f) => [f.webkitRelativePath.split("/").slice(1).join("/"), f]),
  );
  const manifest = entries.get("benchmark.json");
  const meta = manifest ? JSON.parse(await manifest.text()) : {};
  const caseFiles = [...entries.keys()].filter((k) => /^[^/]+\/case\.json$/.test(k)).sort();
  const cases = await Promise.all(
    caseFiles.map(async (key) => {
      const dir = key.split("/")[0];
      const summary = JSON.parse(await entries.get(key).text());
      const readText = async (rel) => {
        const f = entries.get(`${dir}/${rel}`);
        if (!f) throw new Error(`缺少 ${dir}/${rel}`);
        return f.text();
      };
      const prefix = `${dir}/workspace/`;
      const workspace_files = await Promise.all(
        [...entries]
          .filter(([p]) => p.startsWith(prefix))
          .map(async ([p, f]) => {
            const bytes = new Uint8Array(await f.arrayBuffer());
            try {
              if (bytes.includes(0)) throw new Error("binary");
              return {
                rel_path: p.slice(prefix.length),
                encoding: "utf8",
                content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
              };
            } catch {
              let bin = "";
              for (let i = 0; i < bytes.length; i += 8192) {
                bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
              }
              return { rel_path: p.slice(prefix.length), encoding: "base64", content: btoa(bin) };
            }
          }),
      );
      return {
        case_id: summary.case_id,
        title: summary.title,
        stratum: summary.stratum,
        timeout_s: summary.timeout_s ?? summary.timeout_sec,
        prompt: await readText("prompt.md"),
        workspace_files,
        rubric: JSON.parse(await readText("eval/rubric.json")),
      };
    }),
  );
  return { format: "pr48_legacy", id: meta.id || folderName, skill_id: meta.skill_id, cases };
}

jsonInput.addEventListener("change", async () => {
  const file = jsonInput.files[0];
  if (!file) return;
  folderInput.value = "";
  try {
    const parsed = JSON.parse(await file.text());
    stagedBenchPayload = parsed.format ? parsed : { format: "pr48_legacy", ...parsed };
    field("bench-file-name").textContent = file.name;
    field("bench-submit").disabled = false;
    field("bench-error").hidden = true;
  } catch (err) {
    field("bench-error").textContent = err.message;
    field("bench-error").hidden = false;
  }
});

folderInput.addEventListener("change", async () => {
  if (!folderInput.files.length) return;
  jsonInput.value = "";
  try {
    stagedBenchPayload = await folderToPr48Payload([...folderInput.files]);
    field("bench-file-name").textContent = folderInput.files[0].webkitRelativePath.split("/")[0];
    field("bench-submit").disabled = false;
    field("bench-error").hidden = true;
  } catch (err) {
    field("bench-error").textContent = err.message;
    field("bench-error").hidden = false;
  }
});

benchForm.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (!stagedBenchPayload) return;
  const customId = field("bench-id").value.trim();
  const payload = {
    ...stagedBenchPayload,
    ...(customId
      ? stagedBenchPayload.format === "official"
        ? { benchmark_id: customId }
        : { id: customId }
      : {}),
  };
  field("bench-fields").disabled = true;
  field("bench-status").textContent = "正在导入…";
  field("bench-error").hidden = true;
  try {
    const res = await api("/benchmarks/import", { body: payload });
    const importedId = res?.benchmark?.benchmark_id;
    if (importedId) {
      await api("/selection", { body: { selected_benchmark_id: importedId } });
    }
    benchDialog.close();
    announce(`已导入 Benchmark ${importedId || ""}`);
    signature = "";
    await refresh();
  } catch (err) {
    field("bench-error").textContent = err.message;
    field("bench-error").hidden = false;
  } finally {
    field("bench-status").textContent = "";
    field("bench-fields").disabled = false;
  }
});

function openExpDialog() {
  const sources = state?.sources ?? [];
  const benchmarks = state?.benchmarks ?? [];
  field("exp-source").innerHTML = sources
    .map((s) =>
      option(
        s.source_id,
        `${s.source_id} (${s.access_level})`,
        s.source_id === state.selection?.selected_source_id,
      ),
    )
    .join("");
  field("exp-benchmark").innerHTML = benchmarks
    .map((b) =>
      option(
        b.benchmark_id,
        `${b.benchmark_id} (${b.case_ids.length} 题)`,
        b.benchmark_id === state.selection?.selected_benchmark_id,
      ),
    )
    .join("");
  const activeSkills = state?.active_source_health?.active_skills ?? [];
  field("exp-skill").value = activeSkills[0]?.name || "";
  field("exp-error").hidden = true;
  expDialog.showModal();
}

expForm.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  field("exp-fields").disabled = true;
  field("exp-error").hidden = true;
  try {
    const res = await api("/experiments", {
      body: {
        source_id: field("exp-source").value,
        benchmark_id: field("exp-benchmark").value,
        skill_name: field("exp-skill").value.trim(),
        eval_environment: field("exp-env").value,
        gate_policy: field("exp-gate").value,
        runs_per_case: Number(field("exp-runs").value || 2),
      },
    });
    const expId = res?.experiment?.exp_id;
    if (expId) {
      await api("/selection", { body: { selected_exp_id: expId } });
    }
    expDialog.close();
    announce(`已创建实验 ${expId || ""}`);
    signature = "";
    await refresh();
  } catch (err) {
    field("exp-error").textContent = err.message;
    field("exp-error").hidden = false;
  } finally {
    field("exp-fields").disabled = false;
  }
});

overrideForm.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const exp = state?.active_experiment;
  const round = activeRound(exp);
  if (!exp || !round?.candidate_hash) return;
  field("override-fields").disabled = true;
  field("override-error").hidden = true;
  try {
    await api(`/experiments/${encodeURIComponent(exp.exp_id)}/rounds/${round.round}/deploy`, {
      body: {
        candidate_hash: round.candidate_hash,
        rollout_stage: "full",
        request_id: `wb-${Date.now()}`,
        override: {
          reason: field("override-reason").value.trim(),
          acknowledged_regressions: (round.regressions || []).map((r) => r.case_id),
        },
      },
    });
    overrideDialog.close();
    announce("已强制覆盖写回候选 Skill");
    signature = "";
    await refresh();
  } catch (err) {
    field("override-error").textContent = err.message;
    field("override-error").hidden = false;
  } finally {
    field("override-fields").disabled = false;
  }
});

async function openCaseDrawer(caseId) {
  const exp = state?.active_experiment;
  const benchId = exp?.benchmark_id || state?.selection?.selected_benchmark_id;
  if (!benchId) return;
  field("drawer-title").textContent = "加载中…";
  field("drawer-content").innerHTML = "";
  drawer.showModal();
  try {
    const query = exp ? `?exp_id=${encodeURIComponent(exp.exp_id)}` : "";
    const detail = await api(
      `/benchmarks/${encodeURIComponent(benchId)}/cases/${encodeURIComponent(caseId)}${query}`,
    );
    const c = detail.case || {};
    const diff = detail.workspace_diff;
    field("drawer-title").textContent = c.title || caseId;
    field("drawer-content").innerHTML = `
      <div class="status-line">
        <code>${escape(c.case_id || caseId)}</code>
        ${c.stratum ? badge(c.stratum) : ""}
      </div>
      <details class="file-card" open><summary>题干 · prompt.md</summary><pre>${escape(c.prompt || "")}</pre></details>
      <section class="stack"><h3>初始工作区 (${(detail.workspace || []).length})</h3>
        ${(detail.workspace || []).map((f) => `<details class="file-card"><summary><code>${escape(f.rel_path)}</code></summary><pre>${escape(f.content)}</pre></details>`).join("") || '<p class="muted">空工作区</p>'}
      </section>
      ${
        diff
          ? `<section class="stack">
        <h3>运行后工作区 Diff (Round ${diff.round} · ${escape(diff.split)} · ${escape(diff.side)} #${diff.run_index})</h3>
        <dl class="specs">
          ${spec("Session ID", code(diff.session_id))}
          ${spec("Changed Paths", code((diff.changed_paths || []).join(", ") || "无"))}
          ${spec("Removed Paths", code((diff.removed_paths || []).join(", ") || "无"))}
        </dl>
        ${(diff.output_files || []).map((f) => `<details class="file-card"><summary><code>${escape(f.rel_path)}</code></summary><pre>${escape(f.content)}</pre></details>`).join("")}
      </section>`
          : '<p class="muted">暂无该用例的运行 Diff 记录。</p>'
      }`;
  } catch (err) {
    field("drawer-title").textContent = caseId;
    field("drawer-content").innerHTML = `<p class="callout error">${escape(err.message)}</p>`;
  }
}

document.addEventListener("click", (ev) => {
  const stageBtn = ev.target.closest("[data-stage-idx]");
  if (stageBtn) {
    selectedStageIdx = Number(stageBtn.dataset.stageIdx);
    renderWorkbench();
    return;
  }
  const caseBtn = ev.target.closest("[data-case]");
  if (caseBtn) {
    void openCaseDrawer(caseBtn.dataset.case);
    return;
  }
  const btn = ev.target.closest("button[data-action]");
  if (!btn || btn.disabled) return;
  const act = btn.dataset.action;

  if (act === "open-l3") return openL3Dialog();
  if (act === "remove-l3") {
    return void runAction(async () => {
      await api("/connection/remove", { method: "POST", body: {} });
      announce("已断开 L3 连接");
    });
  }
  if (act === "new-source") return openSourceDialog(null);
  if (act === "edit-source") {
    const src =
      state?.sources?.find((s) => s.source_id === state.selection?.selected_source_id) ??
      state?.sources?.[0];
    return openSourceDialog(src || null);
  }
  if (act === "delete-source") {
    const id = state?.selection?.selected_source_id;
    if (!id || !confirm(`确定删除 Source ${id}？`)) return;
    return void runAction(() => api(`/sources/${encodeURIComponent(id)}`, { method: "DELETE" }));
  }
  if (act === "check-health") {
    const id = state?.selection?.selected_source_id;
    if (!id) return;
    return void runAction(async () => {
      const h = await api(`/sources/${encodeURIComponent(id)}/health`);
      announce(h.ok ? "Source 健康检查通过" : `Source 异常: ${h.error?.message || "unknown"}`);
    });
  }
  if (act === "open-benchmark") return openBenchmarkDialog();
  if (act === "pick-folder") return folderInput.click();
  if (act === "pick-json") return jsonInput.click();
  if (act === "open-exp") return openExpDialog();
  if (act === "run-stage" || act === "run-auto") {
    const exp = state?.active_experiment;
    if (!exp) return;
    const stageKey =
      act === "run-auto" ? "auto" : (STAGES[selectedStageIdx]?.key ?? "diagnose_eval");
    return void runAction(async () => {
      const r = await api(
        `/experiments/${encodeURIComponent(exp.exp_id)}/rounds/${exp.current_round}/stages/${encodeURIComponent(stageKey)}/run`,
        { method: "POST", body: {} },
      );
      announce(`已启动 ${stageKey} (${r.run_id})`);
    });
  }
  if (act === "next-round") {
    const exp = state?.active_experiment;
    if (!exp) return;
    return void runAction(() =>
      api(`/experiments/${encodeURIComponent(exp.exp_id)}/rounds/next`, {
        method: "POST",
        body: {},
      }),
    );
  }
  if (act === "deploy-round") {
    const exp = state?.active_experiment;
    const round = activeRound(exp);
    if (!exp || !round?.candidate_hash) return;
    return void runAction(async () => {
      await api(`/experiments/${encodeURIComponent(exp.exp_id)}/rounds/${round.round}/deploy`, {
        method: "POST",
        body: {
          candidate_hash: round.candidate_hash,
          rollout_stage: "full",
          request_id: `wb-${Date.now()}`,
        },
      });
      announce("候选 Skill 已写回目标 Source");
    });
  }
  if (act === "open-override") {
    const exp = state?.active_experiment;
    const round = activeRound(exp);
    field("override-summary").textContent =
      (round?.gate_reasons || []).join("；") || "当前门禁未通过，强制覆盖将写入 L3 审计日志。";
    field("override-reason").value = "";
    field("override-error").hidden = true;
    overrideDialog.showModal();
    return;
  }
  if (act === "export-proof-bundle") {
    const exp = state?.active_experiment;
    const round = activeRound(exp);
    if (!exp || !round) return;
    return void runAction(async () => {
      const bundle = await api(
        `/experiments/${encodeURIComponent(exp.exp_id)}/rounds/${round.round}/proof-bundle`,
        { method: "POST", body: {} },
      );
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${exp.exp_id}-round-${round.round}-proof-bundle.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      announce("已导出 Proof Bundle");
    });
  }
  if (act === "rollback-skill") {
    const exp = state?.active_experiment;
    const round = activeRound(exp);
    if (!exp || !round?.deployed?.backup_id || !round?.candidate_hash) return;
    if (!confirm("确定将当前 Skill 回滚到写回前版本？")) return;
    return void runAction(async () => {
      await api(`/sources/${encodeURIComponent(exp.source_id)}/skills/rollback`, {
        method: "POST",
        body: {
          backup_id: round.deployed.backup_id,
          expected_current_hashes: { [exp.skill_name]: round.candidate_hash },
        },
      });
      announce("已完成回滚");
    });
  }
  if (act === "swap-split") {
    const exp = state?.active_experiment;
    if (!exp?.split) return;
    const fromId = field("swap-from")?.value;
    const toId = field("swap-to")?.value;
    if (!fromId || !toId) return;
    const diagnostic = exp.split.diagnostic.map((id) => (id === fromId ? toId : id));
    const holdout = exp.split.holdout.map((id) => (id === toId ? fromId : id));
    return void runAction(async () => {
      await api(`/experiments/${encodeURIComponent(exp.exp_id)}/split`, {
        method: "PATCH",
        body: { diagnostic, holdout },
      });
      announce("已更新题库分组");
    });
  }
});

document.addEventListener("change", (ev) => {
  const el = ev.target;
  if (el.id === "source-select") {
    void runAction(() => api("/selection", { body: { selected_source_id: el.value } }));
  } else if (el.id === "exp-select") {
    void runAction(() => api("/selection", { body: { selected_exp_id: el.value } }));
  }
});

void refresh();
pollTimer = setInterval(refresh, 1500);
window.addEventListener("beforeunload", () => {
  if (pollTimer) clearInterval(pollTimer);
  if (activeEventSource) activeEventSource.close();
});
