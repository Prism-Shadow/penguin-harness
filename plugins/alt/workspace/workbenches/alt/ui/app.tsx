import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AppFaviconIcon,
  AppTileIcon,
  Button,
  Dropdown,
  EmptyState,
  ICONS,
  Input,
  MenuRadioItem,
  NavRow,
  PenguinLogo,
  SearchInput,
  SidebarControl,
  SidebarSwitcherButton,
  Spinner,
  appArtOf,
  type ImageIconSource,
} from "@prismshadow/penguin-ui";

// The page runtime provides UI types, not the server package.
interface Shortcut {
  agentId: string;
  title: string;
  titleZh?: string;
  agentName: string;
  workbenchId: string;
  tab?: string;
  packageName?: string;
  plugin?: string;
  icon?: ImageIconSource;
  colorIcon?: ImageIconSource;
}

type AppLink = Shortcut & { key: string; owner?: string };
type Space = { name: string; apps: string[]; active?: string };
type Layout = { spaces: Space[]; current: string };
type Catalog = { key: string | null; apps: AppLink[] };

async function read(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(response.statusText);
  return response.json();
}

async function catalog(project: string): Promise<Catalog> {
  const sdk = "../sdk/workbench.js";
  const { apiBase } = await import(sdk);
  const base = apiBase + "/projects/" + encodeURIComponent(project);
  // The signed-in viewer belongs to the host; the catalog belongs to the serving machine.
  const [{ shortcuts }, { user }, { installId }] = await Promise.all([
    read(base + "/app-center"),
    read("/api/me"),
    read(apiBase + "/install"),
  ]);
  // Icon routes start at /api on the serving machine. Resolve them under the same SDK mount.
  const server = new URL(apiBase, location.origin);
  const image = (ref?: ImageIconSource) =>
    ref ? { ...ref, url: new URL("." + ref.url, server).href } : undefined;
  const apps: Shortcut[] = shortcuts.filter((app: Shortcut) => app.packageName !== "alt");
  const owners = new Map<string, string>();
  for (const { agentName, agentId } of apps) {
    const seen = owners.get(agentName);
    owners.set(agentName, seen === undefined || seen === agentId ? agentId : "");
  }
  const many = apps.some((a) => a.agentId !== apps[0]?.agentId);
  return {
    key: installId && JSON.stringify(["browser-first", installId, user.userId, project, apiBase]),
    apps: apps.map((app) => ({
      ...app,
      key: app.agentId + "/" + app.workbenchId,
      owner: many ? (owners.get(app.agentName) ? app.agentName : app.agentId) : undefined,
      icon: image(app.icon),
      colorIcon: image(app.colorIcon),
    })),
  };
}

function restore(key: string | null): Layout {
  try {
    const saved = key && localStorage.getItem(key);
    if (saved) return JSON.parse(saved);
  } catch {
    // Storage can be unavailable in an embedded page.
  }
  return { current: "", spaces: [{ name: "", apps: [] }] };
}

function Clock({ lang }: { lang: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000));
    return () => clearTimeout(timer);
  }, [now]);
  return (
    <time className="clock" dateTime={now.toISOString()}>
      <span>
        {now.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
      </span>
      {now.toLocaleDateString(lang, { weekday: "long", month: "long", day: "numeric" })}
    </time>
  );
}

function icon(app: Shortcut) {
  const appId = app.plugin ? app.plugin + "/" + app.workbenchId : app.workbenchId;
  return { appId, art: appArtOf(appId), image: app.icon, colorImage: app.colorIcon };
}

function Browser({ data, lang }: { data: Catalog; lang: string }) {
  const zh = lang.startsWith("zh");
  const [layout, setLayout] = useState(() => restore(data.key));
  const [menu, setMenu] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const { spaces, current } = layout;
  // Reopening a Workspace is cheap: only the selected page starts after a reload.
  const [opened, setOpened] = useState(() => new Set<string>());
  const space = spaces.find((s) => s.name === current)!;
  const title = (app: Shortcut) => (zh && app.titleZh) || app.title;
  const label = (s: Space) => s.name || (zh ? "我的工作区" : "My workspace");
  const name = draft?.trim();
  const valid = name && !spaces.some((s) => label(s) === name);
  const byKey = new Map(data.apps.map((app) => [app.key, app]));
  const pinned = new Map(spaces.flatMap((s) => s.apps.map((key) => [key, s] as const)));
  const active = space.active ? byKey.get(space.active) : undefined;
  const appName = (app: AppLink) => (app.owner ? title(app) + " · " + app.owner : title(app));
  const term = query.trim().toLowerCase();
  const matches = data.apps.filter((app) =>
    [title(app), app.title, app.agentName, app.agentId].some((s) => s.toLowerCase().includes(term)),
  );

  function select(next: Layout) {
    if (active && !opened.has(active.key)) setOpened(new Set(opened).add(active.key));
    setQuery("");
    setMenu(false);
    setDraft(null);
    setLayout(next);
    try {
      if (data.key) localStorage.setItem(data.key, JSON.stringify(next));
    } catch {
      // The current workspace still works without persistence.
    }
  }

  function update(next: Space) {
    select({ current: next.name, spaces: spaces.map((s) => (s.name === next.name ? next : s)) });
  }

  function open(app: AppLink) {
    const home = pinned.get(app.key) ?? { ...space, apps: [...space.apps, app.key] };
    update({ ...home, active: app.key });
  }

  function close(key: string) {
    update({
      ...space,
      active: space.active === key ? undefined : space.active,
      apps: space.apps.filter((id) => id !== key),
    });
  }

  return (
    <>
      <aside className="sidebar">
        <div className="brand">
          <PenguinLogo src="/penguin-logo.svg" className="logo" />
          Penguin
        </div>
        <div className="switcher">
          <Dropdown
            className="pick"
            open={menu}
            setOpen={setMenu}
            menuClass="workspaces"
            button={<SidebarSwitcherButton label={label(space)} onClick={() => setMenu(!menu)} />}
          >
            {spaces.map((s) => (
              <MenuRadioItem
                key={s.name}
                label={<span className="space-name">{label(s)}</span>}
                checked={s === space}
                onSelect={() => select({ spaces, current: s.name })}
              />
            ))}
          </Dropdown>
          {space.name && !space.apps.length && (
            <SidebarControl
              label={zh ? "删除工作区" : "Delete workspace"}
              glyph={ICONS.trash}
              onClick={() => select({ current: "", spaces: spaces.filter((s) => s !== space) })}
            />
          )}
          <SidebarControl
            label={zh ? "新建工作区" : "New workspace"}
            glyph={ICONS.plus}
            onClick={() => setDraft("")}
          />
        </div>
        {draft !== null && (
          <form
            className="create"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid) select({ current: name, spaces: [...spaces, { name, apps: [] }] });
            }}
          >
            <Input
              autoFocus
              aria-label={zh ? "工作区名称" : "Workspace name"}
              placeholder={zh ? "工作区名称" : "Workspace name"}
              value={draft}
              maxLength={60}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setDraft(null);
              }}
            />
            <div className="actions">
              <Button size="sm" variant="ghost" type="button" onClick={() => setDraft(null)}>
                {zh ? "取消" : "Cancel"}
              </Button>
              <Button size="sm" type="submit" disabled={!valid}>
                {zh ? "创建" : "Create"}
              </Button>
            </div>
          </form>
        )}
        <nav className="tabs">
          <NavRow
            label={zh ? "起始页" : "Start page"}
            glyph={ICONS.house}
            surface="muted"
            active={!active}
            onClick={() => update({ ...space, active: undefined })}
          />
          <div data-penguin-drafts />
          {space.apps.map((key) => {
            const app = byKey.get(key);
            const text = app ? appName(app) : (zh ? "不可用 · " : "Unavailable · ") + key;
            return (
              <div className="tab" key={key}>
                <NavRow
                  label={
                    app ? (
                      <>
                        {title(app)}
                        {app.owner && <small className="owner">{app.owner}</small>}
                      </>
                    ) : (
                      <span className="owner">{text}</span>
                    )
                  }
                  ariaLabel={text}
                  active={active === app && !!app}
                  disabled={!app}
                  surface="muted"
                  glyph={app && <AppFaviconIcon {...icon(app)} size={18} />}
                  tooltip={text}
                  onClick={() => app && open(app)}
                />
                <SidebarControl
                  label={(zh ? "关闭 " : "Close ") + text}
                  glyph={ICONS.cross}
                  onClick={() => close(key)}
                />
              </div>
            );
          })}
        </nav>
      </aside>
      <main className="start" hidden={!!active}>
        <Clock lang={lang} />
        <div className="search">
          <SearchInput
            icon
            value={query}
            onChange={setQuery}
            size="base"
            placeholder={zh ? "搜索工作台或智能体" : "Search workbenches or agents"}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              if (matches.length === 1) open(matches[0]!);
            }}
          />
        </div>
        <div className="apps">
          {matches.map((app) => {
            const home = pinned.get(app.key);
            return (
              <button
                className="launch"
                key={app.key}
                aria-label={appName(app)}
                title={appName(app)}
                onClick={() => open(app)}
              >
                <AppTileIcon {...icon(app)} size={52} />
                <span>{title(app)}</span>
                {app.owner && <small>{app.owner}</small>}
                {home && home !== space && <small>{label(home)}</small>}
              </button>
            );
          })}
          {!matches.length &&
            (data.apps.length
              ? zh
                ? "没有匹配的工作台"
                : "No matching workbenches"
              : zh
                ? "应用中心还没有其他工作台"
                : "No other workbenches in App Center")}
        </div>
      </main>
      {data.apps
        .filter((app) => app === active || (opened.has(app.key) && pinned.has(app.key)))
        .map((app) => (
          <div
            key={app.key}
            hidden={active !== app}
            data-agent-id={app.agentId}
            data-workbench-id={app.workbenchId}
            data-tab={app.tab}
          />
        ))}
    </>
  );
}

function App({ project, lang }: { project: string; lang: string }) {
  const [data, setData] = useState<Catalog | null | "failed">(null);
  useEffect(() => {
    catalog(project).then(setData, () => setData("failed"));
  }, [project]);
  const zh = lang.startsWith("zh");
  if (!data) return <Spinner label={zh ? "载入工作台" : "Loading workbenches"} />;
  if (data === "failed") {
    return (
      <EmptyState
        title={zh ? "此服务器的工作台暂不可用" : "Workbenches unavailable on this server"}
        action={<Button onClick={() => location.reload()}>{zh ? "重试" : "Try again"}</Button>}
      />
    );
  }
  return <Browser data={data} lang={lang} />;
}

const container = document.getElementById("root")!;
const root = createRoot(container);
const host = document.documentElement;
function render() {
  const project = host.dataset.projectId;
  if (!project) return;
  root.render(
    container.dataset.penguinViews === "ready" ? (
      <App key={project} project={project} lang={host.lang} />
    ) : (
      <EmptyState
        title={
          host.lang.startsWith("zh")
            ? "此版本不支持并排工作台"
            : "This Host cannot show workbenches side by side"
        }
      />
    ),
  );
}
const changes = new MutationObserver(render);
changes.observe(container, { attributes: true, attributeFilter: ["data-penguin-views"] });
changes.observe(host, {
  attributes: true,
  attributeFilter: ["data-project-id", "lang"],
});
render();
