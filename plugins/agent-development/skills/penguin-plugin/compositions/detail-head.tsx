// The head of one thing's page: what it is, how it stands, and what can be done with it.
// Take it on top of a project, an order, a contract, a patient; its content follows under it.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Project`, KINDS, the facts and TEXT; delete `Example`. Pass undefined for a thing that is gone.
// How a delete asks, and when Undo is enough: kit/flows/destructive-actions.md.
import { useState } from "react";
import { CalendarDaysIcon, CircleAlertIcon, MegaphoneIcon, WrenchIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, ConfirmDialog, DescriptionList, DescriptionListDetails,
  DescriptionListItem, DescriptionListTerm, Empty, EmptyContent, EmptyHeader, EmptyTitle, IconTile,
  kindColorsOf, PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription,
  PageHeaderMedia, PageHeaderMore, PageHeaderSecondary, PageHeaderTitle, Skeleton, Status, toast,
  useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

const KINDS = { event: CalendarDaysIcon, campaign: MegaphoneIcon, repair: WrenchIcon };
const colors = kindColorsOf(Object.keys(KINDS));
type Project = {
  name: string;
  kind: keyof typeof KINDS;
  done: boolean;
  /** YYYY-MM-DD, or "" */
  due: string;
  customer: string;
  budget: number;
};

const en = {
  kinds: { event: "Event", campaign: "Campaign", repair: "Repair" },
  running: "In progress",
  done: "Finished",
  finish: "Finish project",
  openAgain: "Open again",
  finished: "Project finished",
  openedAgain: "Project opened again",
  undo: "Undo",
  edit: "Edit",
  copy: "Duplicate",
  remove: "Delete",
  removeAsk: (name: string) => `Delete “${name}”?`,
  forGood: "Its tasks and files are deleted with it. This can’t be undone.",
  cost: "Budget",
  due: "Due",
  customer: "Customer",
  gone: "This project was deleted",
  back: "All projects",
  loadFailed: "The project couldn’t be loaded",
  again: "Try again",
  notDone: "Nothing was changed. Try again.",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    kinds: { event: "活动", campaign: "推广", repair: "维修" },
    running: "进行中",
    done: "已完成",
    finish: "完成项目",
    openAgain: "重新打开",
    finished: "项目已完成",
    openedAgain: "项目已重新打开",
    undo: "撤销",
    edit: "编辑",
    copy: "复制一份",
    remove: "删除",
    removeAsk: (name) => `删除“${name}”？`,
    forGood: "其中的任务和文件会一起删除，删除后无法恢复。",
    cost: "预算",
    due: "截止日",
    customer: "客户",
    gone: "这个项目已删除",
    back: "全部项目",
    loadFailed: "项目加载失败",
    again: "重试",
    notDone: "没有任何改动，请重试。",
  },
};

type Props = {
  /** `null` while it loads, `undefined` when there is none (any more): what `find` gives. */
  project: Project | null | undefined;
  failed?: boolean;
  again: () => void;
  back: () => void;
  edit: () => void;
  copy: () => void;
  /** Both change the project, and throw when that fails. */
  setDone: (done: boolean) => Promise<unknown>;
  remove: () => Promise<unknown>;
};

export function ProjectHead({ project, failed, again, back, edit, copy, setDone, remove }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [busy, setBusy] = useState(false);
  const [asks, setAsks] = useState(false);

  if (!project && failed)
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={again}>
            {t.again}
          </Button>
        </AlertAction>
      </Alert>
    );
  if (project === null)
    return (
      <div
        aria-busy="true"
        className="flex animate-in flex-col gap-6 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        <Skeleton className="h-10 w-72 max-w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  if (project === undefined)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{t.gone}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" onClick={back}>
            {t.back}
          </Button>
        </EmptyContent>
      </Empty>
    );

  /** Runs a change; a failure is told where the person looks. */
  async function act(change: () => Promise<unknown>, said?: string, undo?: () => void) {
    setBusy(true);
    try {
      await change();
      if (said) toast.add({ title: said, actionProps: { children: t.undo, onClick: undo } });
    } catch {
      toast.add({ title: t.notDone });
    }
    setBusy(false);
  }
  const toggle = (done: boolean): Promise<void> =>
    act(
      () => setDone(done),
      done ? t.finished : t.openedAgain,
      () => void act(() => setDone(!done)),
    );

  const Icon = KINDS[project.kind];
  const facts = [
    { term: t.customer, is: project.customer },
    {
      term: t.due,
      is:
        project.due &&
        new Date(`${project.due}T00:00`).toLocaleDateString(locale, { dateStyle: "medium" }),
    },
    {
      term: t.cost,
      is: new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "USD",
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: 0,
      }).format(project.budget),
    },
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader>
        <PageHeaderMedia>
          <IconTile size={40} color={colors.get(project.kind)}>
            <Icon />
          </IconTile>
        </PageHeaderMedia>
        <PageHeaderContent>
          <PageHeaderTitle>{project.name}</PageHeaderTitle>
          <PageHeaderDescription render={<div />} className="flex flex-wrap gap-x-3">
            {t.kinds[project.kind]}
            <Status status={project.done ? "success" : "running"}>
              {project.done ? t.done : t.running}
            </Status>
          </PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <PageHeaderMore>
            <Button variant="outline" onClick={copy}>
              {t.copy}
            </Button>
            <Button variant="destructive" onClick={() => setAsks(true)}>
              {t.remove}
            </Button>
          </PageHeaderMore>
          <PageHeaderSecondary>
            <Button variant="outline" onClick={edit}>
              {t.edit}
            </Button>
          </PageHeaderSecondary>
          <Button
            variant={project.done ? "outline" : "default"}
            disabled={busy}
            focusableWhenDisabled
            onClick={() => void toggle(!project.done)}
          >
            {project.done ? t.openAgain : t.finish}
          </Button>
        </PageHeaderActions>
      </PageHeader>
      <DescriptionList>
        {facts.map(({ term, is }) =>
          is ? (
            <DescriptionListItem key={term}>
              <DescriptionListTerm>{term}</DescriptionListTerm>
              <DescriptionListDetails>{is}</DescriptionListDetails>
            </DescriptionListItem>
          ) : null,
        )}
      </DescriptionList>
      <ConfirmDialog
        open={asks}
        title={t.removeAsk(project.name)}
        description={t.forGood}
        confirmLabel={t.remove}
        variant="destructive"
        busy={busy}
        onClose={() => setAsks(false)}
        onConfirm={() => void act(remove).then(() => setAsks(false))}
      />
    </div>
  );
}

// Example data. Your page passes the project it has open.
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  const [project, setProject] = useState<Project | undefined>({
    name: zh ? "春季开放日" : "Spring open day",
    kind: "event",
    done: false,
    due: "2026-04-18",
    customer: zh ? "示例客户" : "Example customer",
    budget: 5400,
  });
  const nothing = () => {};
  return (
    <ProjectHead
      project={project}
      again={nothing}
      back={nothing}
      edit={nothing}
      copy={nothing}
      setDone={async (done) => setProject((now) => now && { ...now, done })}
      remove={async () => setProject(undefined)}
      {...props}
    />
  );
}
